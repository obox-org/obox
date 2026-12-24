use pyo3::prelude::*;
use pyo3::types::{PyDict, PyModule};
use std::ffi::CString;
use std::path::Path;

const WEBAGG_BOOTSTRAP_PY: &str = r##"
import base64
import io
import json
import os
import sys
import time
import traceback

if not os.environ.get("MPLCONFIGDIR"):
    try:
        _mpl_cache = os.path.join(os.path.expanduser("~"), ".obox", "mpl-cache")
        os.makedirs(_mpl_cache, exist_ok=True)
        os.environ["MPLCONFIGDIR"] = _mpl_cache
    except Exception:
        pass

try:
    import numpy as _obox_np  # noqa: F401
except Exception:
    _obox_np = None

import matplotlib
matplotlib.use("Agg", force=True)
import matplotlib.pyplot as plt
from matplotlib.backends.backend_webagg_core import (
    FigureCanvasWebAggCore,
    FigureManagerWebAgg,
    NavigationToolbar2WebAgg,
)


class _OboxFigureManagerWebAgg(FigureManagerWebAgg):
    """FigureManagerWebAgg with NavigationToolbar2WebAgg enabled for Home/Back/Forward/Pan/Zoom."""

    _toolbar2_class = NavigationToolbar2WebAgg

plt.rcParams["figure.max_open_warning"] = 0
plt.rcParams["path.simplify"] = True
plt.rcParams["agg.path.chunksize"] = 10000

_THEME_RC_KEYS = (
    "figure.facecolor",
    "axes.facecolor",
    "axes.edgecolor",
    "axes.labelcolor",
    "axes.titlecolor",
    "text.color",
    "xtick.color",
    "ytick.color",
    "grid.color",
    "grid.alpha",
    "legend.facecolor",
    "legend.edgecolor",
    "savefig.facecolor",
    "savefig.edgecolor",
)
_BASE_THEME_RC = {k: plt.rcParams[k] for k in _THEME_RC_KEYS if k in plt.rcParams}

_STATE = {
    "manager": None,
    "canvas": None,
    "ws": None,
    "fig": None,
    "figure_count": 0,
    "warmed": False,
}


class _OboxWebAggSocket:
    """In-process WebAgg socket adapter (zero Tornado / zero HTTP server required)."""

    supports_binary = True

    def __init__(self):
        self.messages = []

    def send_json(self, content):
        if isinstance(content, dict):
            self.messages.append({"kind": "json", "data": content})
        else:
            self.messages.append({"kind": "json", "data": {"type": "raw", "value": str(content)}})

    def send_binary(self, blob):
        raw = bytes(blob) if not isinstance(blob, bytes) else blob
        if not raw:
            return
        self.messages.append(
            {
                "kind": "binary",
                "mime": "image/png",
                "data": base64.b64encode(raw).decode("ascii"),
            }
        )

    def drain(self):
        out = self.messages
        self.messages = []
        return out


def _default_subplots():
    return {
        "left": 0.125,
        "right": 0.9,
        "bottom": 0.11,
        "top": 0.88,
        "wspace": 0.2,
        "hspace": 0.2,
    }


def _get_toolbar(manager):
    if manager is None:
        return None
    tb = getattr(manager, "toolbar", None)
    if tb is None and getattr(manager, "canvas", None) is not None:
        tb = getattr(manager.canvas, "toolbar", None)
    return tb


def _extract_toolbar_state(manager):
    if manager is None or manager.canvas is None:
        return {
            "mode": "none",
            "canBack": False,
            "canForward": False,
            "subplots": _default_subplots(),
        }

    tb = _get_toolbar(manager)
    mode_obj = getattr(tb, "mode", "") if tb is not None else ""
    mode_raw = str(getattr(mode_obj, "name", mode_obj) or "").lower()
    if "pan" in mode_raw:
        mode = "pan"
    elif "zoom" in mode_raw:
        mode = "zoom"
    else:
        mode = "none"

    can_back = False
    can_forward = False
    nav = getattr(tb, "_nav_stack", None)
    if nav is not None:
        pos = getattr(nav, "_pos", 0)
        elems = getattr(nav, "_elements", [])
        can_back = pos > 0
        can_forward = pos < len(elems) - 1

    sp = getattr(manager.canvas.figure, "subplotpars", None)
    subplots = (
        {
            "left": round(float(sp.left), 3),
            "right": round(float(sp.right), 3),
            "bottom": round(float(sp.bottom), 3),
            "top": round(float(sp.top), 3),
            "wspace": round(float(sp.wspace), 3),
            "hspace": round(float(sp.hspace), 3),
        }
        if sp is not None
        else _default_subplots()
    )

    return {
        "mode": mode,
        "canBack": can_back,
        "canForward": can_forward,
        "subplots": subplots,
    }


def _canvas_metrics(canvas):
    if canvas is None:
        return 0, 0, 1.0
    dpr = float(getattr(canvas, "device_pixel_ratio", 1.0) or 1.0)
    w_px, h_px = canvas.get_width_height()
    css_w = max(1, int(round(w_px / dpr))) if dpr > 0 else int(w_px)
    css_h = max(1, int(round(h_px / dpr))) if dpr > 0 else int(h_px)
    return css_w, css_h, dpr


def _sanitize_mpl_color(raw, fallback):
    if raw is None:
        return fallback
    s = str(raw).strip()
    if not s:
        return fallback
    low = s.lower()
    if low in ("transparent", "none"):
        return fallback
    if low.startswith("rgb(") or low.startswith("rgba("):
        try:
            inner = s[s.index("(") + 1 : s.rindex(")")]
            parts = [p.strip() for p in inner.split(",")]
            if len(parts) >= 3:
                r = max(0, min(255, int(round(float(parts[0])))))
                g = max(0, min(255, int(round(float(parts[1])))))
                b = max(0, min(255, int(round(float(parts[2])))))
                return f"#{r:02x}{g:02x}{b:02x}"
        except Exception:
            return fallback
    if s.startswith("#") and len(s) in (4, 5, 7, 9):
        return s
    try:
        from matplotlib import colors as _mcolors
        if _mcolors.is_color_like(s):
            return s
    except Exception:
        pass
    return fallback


def _set_canvas_dpr(canvas, dpr):
    for attr in ("set_device_pixel_ratio", "_set_device_pixel_ratio"):
        fn = getattr(canvas, attr, None)
        if callable(fn):
            try:
                fn(float(dpr))
                return
            except Exception:
                pass


def _apply_theme(theme):
    plt.rcParams.update(_BASE_THEME_RC)
    if not isinstance(theme, dict) or theme.get("classic"):
        return

    dark = bool(theme.get("dark", True))
    default_bg = "#121417" if dark else "#ffffff"
    default_surface = "#181b20" if dark else "#f8fafc"
    default_text = "#e5e7eb" if dark else "#111827"
    default_muted = "#9ca3af" if dark else "#6b7280"
    default_border = "#2f3542" if dark else "#d1d5db"

    bg = _sanitize_mpl_color(theme.get("bg"), default_bg)
    surface = _sanitize_mpl_color(theme.get("surface"), default_surface)
    text = _sanitize_mpl_color(theme.get("text"), default_text)
    muted = _sanitize_mpl_color(theme.get("muted"), default_muted)
    border = _sanitize_mpl_color(theme.get("border"), default_border)

    plt.rcParams.update(
        {
            "figure.facecolor": bg,
            "axes.facecolor": surface,
            "axes.edgecolor": border,
            "axes.labelcolor": text,
            "axes.titlecolor": text,
            "text.color": text,
            "xtick.color": muted,
            "ytick.color": muted,
            "grid.color": border,
            "grid.alpha": 0.45,
            "legend.facecolor": surface,
            "legend.edgecolor": border,
            "savefig.facecolor": bg,
            "savefig.edgecolor": bg,
        }
    )


def _save_fig_png_fast(fig, dpi):
    buf = io.BytesIO()
    try:
        fig.savefig(
            buf,
            format="png",
            dpi=dpi,
            facecolor=fig.get_facecolor(),
            edgecolor="none",
            pil_kwargs={"compress_level": 1},
        )
    except TypeError:
        buf = io.BytesIO()
        fig.savefig(
            buf,
            format="png",
            dpi=dpi,
            facecolor=fig.get_facecolor(),
            edgecolor="none",
        )
    return buf.getvalue()


def _encode_canvas_png_fast(canvas):
    """Fast compress_level=1 PNG encoder for silky interactive pan/zoom updates."""
    try:
        rgba = canvas.buffer_rgba()
        from PIL import Image as _PilImage
        img = _PilImage.fromarray(rgba, mode="RGBA")
        bio = io.BytesIO()
        img.save(bio, format="PNG", compress_level=1)
        return bio.getvalue()
    except Exception:
        bio = io.BytesIO()
        canvas.print_png(bio)
        return bio.getvalue()


def _flush_webagg_messages(manager, canvas, ws, force_frame=False, already_drawn=False, fast_interactive=False):
    """Collects WebAgg socket output and resolves pending draw/refresh frames without dropping frames."""
    msgs = ws.drain()
    needs_refresh = force_frame or any(
        m.get("kind") == "json"
        and isinstance(m.get("data"), dict)
        and m["data"].get("type") in ("draw", "refresh")
        for m in msgs
    )
    has_binary = any(m.get("kind") == "binary" and m.get("data") for m in msgs)

    if fast_interactive and needs_refresh and not has_binary:
        try:
            if not already_drawn:
                # Render the Agg buffer directly without triggering slow default level-6 PNG encoding
                from matplotlib.backends.backend_agg import FigureCanvasAgg as _AggCanvas
                _AggCanvas.draw(canvas)
            png_bytes = _encode_canvas_png_fast(canvas)
            if png_bytes:
                ws.drain()
                msgs.append({"kind": "json", "data": {"type": "image_mode", "mode": "full"}})
                msgs.append(
                    {
                        "kind": "binary",
                        "mime": "image/png",
                        "data": base64.b64encode(png_bytes).decode("ascii"),
                    }
                )
                has_binary = True
        except Exception:
            has_binary = False

    if needs_refresh and not has_binary:
        if force_frame:
            try:
                setattr(canvas, "_force_full", True)
            except Exception:
                pass
        if not already_drawn:
            try:
                # FigureCanvasWebAggCore.draw() renders and calls manager.refresh_all(),
                # pushing image_mode + binary PNG onto ws. Keep those messages!
                canvas.draw()
                msgs.extend(ws.drain())
            except Exception:
                pass
        has_binary = any(m.get("kind") == "binary" and m.get("data") for m in msgs)
        if not has_binary:
            try:
                manager.refresh_all()
                msgs.extend(ws.drain())
            except Exception:
                pass
        has_binary = any(m.get("kind") == "binary" and m.get("data") for m in msgs)

    if force_frame and not has_binary:
        try:
            setattr(canvas, "_force_full", True)
            if not already_drawn:
                canvas.draw()
                msgs.extend(ws.drain())
            has_binary = any(m.get("kind") == "binary" and m.get("data") for m in msgs)
            if not has_binary:
                buf = _encode_canvas_png_fast(canvas)
                if buf:
                    msgs.append({"kind": "json", "data": {"type": "image_mode", "mode": "full"}})
                    msgs.append(
                        {
                            "kind": "binary",
                            "mime": "image/png",
                            "data": base64.b64encode(bytes(buf)).decode("ascii"),
                        }
                    )
        except Exception:
            pass

    if any(m.get("kind") == "binary" and m.get("data") for m in msgs):
        try:
            manager.handle_json({"type": "ack"})
            ws.drain()
        except Exception:
            pass

    # Filter out internal draw/refresh triggers already satisfied above
    filtered = [
        m
        for m in msgs
        if not (
            m.get("kind") == "json"
            and isinstance(m.get("data"), dict)
            and m["data"].get("type") in ("draw", "refresh")
        )
    ]

    # Always ensure image_mode precedes binary frames so the client knows full vs diff
    if any(m.get("kind") == "binary" and m.get("data") for m in filtered):
        has_mode = any(
            m.get("kind") == "json"
            and isinstance(m.get("data"), dict)
            and m["data"].get("type") == "image_mode"
            for m in filtered
        )
        if not has_mode:
            cur_mode = "full" if (force_frame or fast_interactive) else str(getattr(canvas, "_current_image_mode", "full") or "full")
            if cur_mode not in ("full", "diff"):
                cur_mode = "full"
            filtered.insert(0, {"kind": "json", "data": {"type": "image_mode", "mode": cur_mode}})

    return filtered


def _dispose_current():
    mgr = _STATE.get("manager")
    ws = _STATE.get("ws")
    if mgr is not None and ws is not None:
        try:
            mgr.remove_web_socket(ws)
        except Exception:
            pass
    _STATE["manager"] = None
    _STATE["canvas"] = None
    _STATE["ws"] = None
    _STATE["fig"] = None
    _STATE["figure_count"] = 0
    plt.close("all")


def _handle_warmup():
    started = time.perf_counter()
    if not _STATE.get("warmed"):
        try:
            from matplotlib import font_manager as _fm
            _fm.findfont("DejaVu Sans")
        except Exception:
            pass
        _STATE["warmed"] = True
    duration_ms = int(round((time.perf_counter() - started) * 1000))
    return {"ok": True, "warmed": True, "durationMs": duration_ms, "messages": []}


def _handle_render(cmd):
    started = time.perf_counter()
    code = str(cmd.get("code") or "")
    theme = cmd.get("theme")
    dpr = float(cmd.get("dpr") or 1.0)
    if dpr < 1.0:
        dpr = 1.0
    if dpr > 3.0:
        dpr = 3.0

    _dispose_current()
    _apply_theme(theme)

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    prev_stdout = sys.stdout
    prev_stderr = sys.stderr
    prev_show = plt.show

    sys.stdout = stdout_buf
    sys.stderr = stderr_buf
    plt.show = lambda *a, **kw: None

    ok = True
    error_msg = None
    exec_globals = {"__name__": "__obox_webagg__"}

    try:
        exec(compile(code, "<obox-matplotlib-webagg>", "exec"), exec_globals)
    except Exception as exc:
        ok = False
        error_msg = str(exc)
        stderr_buf.write(traceback.format_exc())
    finally:
        sys.stdout = prev_stdout
        sys.stderr = prev_stderr
        plt.show = prev_show

    fignums = list(plt.get_fignums())
    figure_count = len(fignums)
    messages = []
    css_w, css_h = 0, 0
    toolbar_state = _extract_toolbar_state(None)

    if ok and figure_count > 0:
        fig_num = fignums[-1]
        fig = plt.figure(fig_num)
        canvas = FigureCanvasWebAggCore(fig)
        _set_canvas_dpr(canvas, dpr)
        manager = _OboxFigureManagerWebAgg(canvas, fig_num)
        if getattr(manager, "toolbar", None) is None:
            manager.toolbar = NavigationToolbar2WebAgg(canvas)
        if getattr(canvas, "toolbar", None) is None:
            canvas.toolbar = manager.toolbar
        ws = _OboxWebAggSocket()
        manager.add_web_socket(ws)
        try:
            manager.handle_json({"type": "supports_binary", "value": True})
        except Exception:
            pass

        setattr(canvas, "_force_full", True)
        canvas.draw()
        try:
            tb = _get_toolbar(manager)
            if tb is not None and tb._nav_stack() is None:
                tb.push_current()
        except Exception:
            pass
        messages = _flush_webagg_messages(manager, canvas, ws, force_frame=True, already_drawn=True)

        _STATE["manager"] = manager
        _STATE["canvas"] = canvas
        _STATE["ws"] = ws
        _STATE["fig"] = fig
        _STATE["figure_count"] = figure_count
        _STATE["warmed"] = True

        css_w, css_h, dpr = _canvas_metrics(canvas)
        toolbar_state = _extract_toolbar_state(manager)

    duration_ms = int(round((time.perf_counter() - started) * 1000))
    return {
        "ok": ok,
        "stdout": stdout_buf.getvalue(),
        "stderr": stderr_buf.getvalue(),
        "error": error_msg,
        "durationMs": duration_ms,
        "figureCount": figure_count,
        "width": css_w,
        "height": css_h,
        "dpr": dpr,
        "subplots": toolbar_state["subplots"],
        "toolbarState": toolbar_state,
        "messages": messages,
        "backend": "matplotlib-webagg",
    }


def _apply_2d_wheel_zoom(manager, canvas, fig, event):
    """Smooth cursor-centered wheel zoom for 2D rectilinear axes with full nav-stack history."""
    try:
        x_disp = float(event.get("x", 0.0))
        y_top = float(event.get("y", 0.0))
        y_disp = float(canvas.get_renderer().height) - y_top
        step = float(event.get("step", 0.0))
        if step == 0.0:
            return False

        target_ax = None
        for ax in reversed(fig.get_axes()):
            if getattr(ax, "name", "") != "rectilinear":
                continue
            if not ax.get_navigate():
                continue
            bbox = ax.bbox
            if bbox is not None and bbox.contains(x_disp, y_disp):
                target_ax = ax
                break
        if target_ax is None:
            return False

        tb = _get_toolbar(manager)
        if tb is not None and tb._nav_stack() is None:
            tb.push_current()

        inv = target_ax.transData.inverted()
        xdata, ydata = inv.transform((x_disp, y_disp))
        x0, x1 = target_ax.get_xlim()
        y0, y1 = target_ax.get_ylim()
        clamped_step = max(-12.0, min(12.0, step))
        scale = 0.86 ** clamped_step
        new_x0 = xdata - (xdata - x0) * scale
        new_x1 = xdata + (x1 - xdata) * scale
        new_y0 = ydata - (ydata - y0) * scale
        new_y1 = ydata + (y1 - ydata) * scale
        if new_x0 == new_x1 or new_y0 == new_y1:
            return False

        target_ax.set_xlim(new_x0, new_x1)
        target_ax.set_ylim(new_y0, new_y1)
        if tb is not None:
            tb.push_current()
        canvas.draw_idle()
        return True
    except Exception:
        return False


def _handle_event(cmd):
    manager = _STATE.get("manager")
    canvas = _STATE.get("canvas")
    ws = _STATE.get("ws")
    fig = _STATE.get("fig")
    if manager is None or canvas is None or ws is None:
        return {"ok": False, "error": "No active Matplotlib WebAgg figure", "messages": []}

    raw_event = cmd.get("event")
    if not isinstance(raw_event, dict):
        return {"ok": False, "error": "Missing WebAgg event payload", "messages": []}

    event = dict(raw_event)
    ev_type = event.get("type")
    if ev_type in ("button_press", "button_release", "dblclick", "motion_notify", "scroll", "figure_enter", "figure_leave"):
        btn = event.get("button", 0)
        if not isinstance(btn, int):
            event["button"] = 0
        btns = event.get("buttons", 0)
        if not isinstance(btns, int):
            event["buttons"] = 0
        if "modifiers" not in event or not isinstance(event.get("modifiers"), list):
            event["modifiers"] = []

    if ev_type == "resize":
        if "dpr" in event:
            _set_canvas_dpr(canvas, event["dpr"])

    pre_limits = None
    if ev_type == "scroll" and fig is not None:
        try:
            pre_limits = [(ax.get_xlim(), ax.get_ylim()) for ax in fig.get_axes() if getattr(ax, "name", "") == "rectilinear"]
        except Exception:
            pre_limits = None

    try:
        manager.handle_json(event)
    except Exception as exc:
        return {"ok": False, "error": str(exc), "messages": []}

    if ev_type == "scroll" and fig is not None:
        changed = False
        if pre_limits is not None:
            try:
                post_limits = [(ax.get_xlim(), ax.get_ylim()) for ax in fig.get_axes() if getattr(ax, "name", "") == "rectilinear"]
                changed = post_limits != pre_limits
            except Exception:
                changed = False
        if not changed:
            _apply_2d_wheel_zoom(manager, canvas, fig, event)

    force_frame = ev_type in ("refresh", "resize")
    fast_interactive = ev_type in ("motion_notify", "scroll", "button_release")
    messages = _flush_webagg_messages(
        manager,
        canvas,
        ws,
        force_frame=force_frame,
        already_drawn=False,
        fast_interactive=fast_interactive,
    )
    css_w, css_h, dpr = _canvas_metrics(canvas)

    return {
        "ok": True,
        "width": css_w,
        "height": css_h,
        "dpr": dpr,
        "toolbarState": _extract_toolbar_state(manager),
        "messages": messages,
    }


def _handle_toolbar(cmd):
    manager = _STATE.get("manager")
    canvas = _STATE.get("canvas")
    ws = _STATE.get("ws")
    fig = _STATE.get("fig")
    if manager is None or canvas is None or ws is None:
        return {"ok": False, "error": "No active Matplotlib WebAgg figure", "messages": []}

    action = str(cmd.get("action") or "")
    if action not in ("home", "back", "forward", "pan", "zoom"):
        return {"ok": False, "error": f"Unsupported toolbar action: {action}", "messages": []}

    tb = _get_toolbar(manager)
    if tb is None:
        tb = NavigationToolbar2WebAgg(canvas)
        manager.toolbar = tb
        canvas.toolbar = tb

    handled = False
    try:
        manager.handle_json({"type": "toolbar_button", "name": action})
        handled = True
    except Exception:
        handled = False

    if not handled:
        fn = getattr(tb, action, None)
        if callable(fn):
            fn()
            handled = True

    if action == "home" and fig is not None:
        nav = getattr(tb, "_nav_stack", None)
        if nav is None or len(getattr(nav, "_elements", [])) == 0:
            for ax in fig.get_axes():
                try:
                    ax.autoscale()
                except Exception:
                    pass
            canvas.draw_idle()

    force_frame = action in ("home", "back", "forward")
    messages = _flush_webagg_messages(manager, canvas, ws, force_frame=force_frame, already_drawn=False)
    toolbar_state = _extract_toolbar_state(manager)

    if action in ("pan", "zoom"):
        # Clear any stale rubberband rectangle on mode switch
        messages.append({"kind": "json", "data": {"type": "rubberband", "x0": -1, "y0": -1, "x1": -1, "y1": -1}})
        has_cursor = any(
            m.get("kind") == "json" and isinstance(m.get("data"), dict) and m["data"].get("type") == "cursor"
            for m in messages
        )
        if not has_cursor:
            mode_cursor = "move" if toolbar_state["mode"] == "pan" else "crosshair" if toolbar_state["mode"] == "zoom" else "default"
            messages.append({"kind": "json", "data": {"type": "cursor", "cursor": mode_cursor}})

    css_w, css_h, dpr = _canvas_metrics(canvas)

    return {
        "ok": True,
        "width": css_w,
        "height": css_h,
        "dpr": dpr,
        "toolbarState": toolbar_state,
        "messages": messages,
    }


def _handle_subplots(cmd):
    manager = _STATE.get("manager")
    canvas = _STATE.get("canvas")
    ws = _STATE.get("ws")
    fig = _STATE.get("fig")
    if manager is None or canvas is None or ws is None or fig is None:
        return {"ok": False, "error": "No active Matplotlib WebAgg figure", "messages": []}

    params = cmd.get("params") or {}
    left = float(params.get("left", 0.125))
    right = float(params.get("right", 0.9))
    bottom = float(params.get("bottom", 0.11))
    top = float(params.get("top", 0.88))
    wspace = float(params.get("wspace", 0.2))
    hspace = float(params.get("hspace", 0.2))

    if left >= right - 0.05:
        right = min(0.99, left + 0.05)
    if bottom >= top - 0.05:
        top = min(0.99, bottom + 0.05)

    fig.subplots_adjust(
        left=left, right=right, bottom=bottom, top=top, wspace=wspace, hspace=hspace
    )
    canvas.draw()
    messages = _flush_webagg_messages(manager, canvas, ws, force_frame=True, already_drawn=True)
    css_w, css_h, dpr = _canvas_metrics(canvas)

    return {
        "ok": True,
        "width": css_w,
        "height": css_h,
        "dpr": dpr,
        "toolbarState": _extract_toolbar_state(manager),
        "messages": messages,
    }


def _handle_grid(cmd):
    manager = _STATE.get("manager")
    canvas = _STATE.get("canvas")
    ws = _STATE.get("ws")
    fig = _STATE.get("fig")
    if manager is None or canvas is None or ws is None or fig is None:
        return {"ok": False, "error": "No active Matplotlib WebAgg figure", "messages": []}

    enabled = bool(cmd.get("enabled", True))
    for ax in fig.get_axes():
        ax.grid(enabled)
    canvas.draw()
    messages = _flush_webagg_messages(manager, canvas, ws, force_frame=True, already_drawn=True)
    css_w, css_h, dpr = _canvas_metrics(canvas)

    return {
        "ok": True,
        "width": css_w,
        "height": css_h,
        "dpr": dpr,
        "toolbarState": _extract_toolbar_state(manager),
        "messages": messages,
    }


def _handle_export_png(cmd):
    fig = _STATE.get("fig")
    if fig is None:
        return {"ok": False, "error": "No active Matplotlib WebAgg figure", "pngBase64": ""}

    dpi = int(cmd.get("dpi") or 200)
    dpi = max(72, min(dpi, 600))
    png_bytes = _save_fig_png_fast(fig, dpi)
    b64 = base64.b64encode(png_bytes).decode("ascii")
    return {
        "ok": True,
        "pngBase64": b64,
        "base64": b64,
        "dataUrl": f"data:image/png;base64,{b64}",
    }


def _handle_render_png(cmd):
    """Executes Matplotlib code in-process via obox_py.pyd, renders a crisp PNG, and immediately closes temp figures."""
    started = time.perf_counter()
    code = str(cmd.get("code") or "")
    theme = cmd.get("theme")
    dpi = int(cmd.get("dpi") or 150)
    dpi = max(72, min(dpi, 600))
    extra_globals = cmd.get("globals")

    prev_fignums = set(plt.get_fignums())
    prev_theme_rc = {k: plt.rcParams[k] for k in _THEME_RC_KEYS if k in plt.rcParams}
    _apply_theme(theme)

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    prev_stdout = sys.stdout
    prev_stderr = sys.stderr
    prev_show = plt.show

    sys.stdout = stdout_buf
    sys.stderr = stderr_buf
    plt.show = lambda *a, **kw: None

    ok = True
    error_msg = None
    exec_globals = {"__name__": "__obox_matplotlib_render__"}
    if isinstance(extra_globals, dict):
        exec_globals.update(extra_globals)

    try:
        exec(compile(code, "<obox-matplotlib-render>", "exec"), exec_globals)
    except Exception as exc:
        ok = False
        error_msg = str(exc)
        stderr_buf.write(traceback.format_exc())
    finally:
        sys.stdout = prev_stdout
        sys.stderr = prev_stderr
        plt.show = prev_show

    all_fignums = list(plt.get_fignums())
    new_fignums = [n for n in all_fignums if n not in prev_fignums]
    target_nums = new_fignums if new_fignums else all_fignums
    figure_count = len(new_fignums) if new_fignums else len(all_fignums)

    png_b64 = ""
    px_w = 0
    px_h = 0

    try:
        if ok and target_nums:
            fig = plt.figure(target_nums[-1])
            width_in = cmd.get("widthInches")
            height_in = cmd.get("heightInches")
            width_px = cmd.get("width")
            height_px = cmd.get("height")
            if width_in and height_in:
                try:
                    fig.set_size_inches(float(width_in), float(height_in), forward=True)
                except Exception:
                    pass
            elif width_px and height_px:
                try:
                    fig.set_size_inches(
                        max(1.5, float(width_px) / float(dpi)),
                        max(1.5, float(height_px) / float(dpi)),
                        forward=True,
                    )
                except Exception:
                    pass

            png_bytes = _save_fig_png_fast(fig, dpi)
            png_b64 = base64.b64encode(png_bytes).decode("ascii")
            w_in, h_in = fig.get_size_inches()
            px_w = max(1, int(round(float(w_in) * dpi)))
            px_h = max(1, int(round(float(h_in) * dpi)))
            _STATE["warmed"] = True
        elif ok and not target_nums:
            ok = False
            error_msg = "Matplotlib script executed without creating any figure."
    except Exception as exc:
        ok = False
        error_msg = str(exc)
        stderr_buf.write(traceback.format_exc())
    finally:
        for fig_num in new_fignums:
            try:
                plt.close(fig_num)
            except Exception:
                pass
        try:
            plt.rcParams.update(prev_theme_rc)
        except Exception:
            pass

    duration_ms = int(round((time.perf_counter() - started) * 1000))
    return {
        "ok": ok,
        "stdout": stdout_buf.getvalue(),
        "stderr": stderr_buf.getvalue(),
        "error": error_msg,
        "durationMs": duration_ms,
        "figureCount": figure_count,
        "width": px_w,
        "height": px_h,
        "dpi": dpi,
        "pngBase64": png_b64,
        "base64": png_b64,
        "dataUrl": f"data:image/png;base64,{png_b64}" if png_b64 else "",
        "backend": "matplotlib-webagg-pyd",
    }


def dispatch(cmd_json):
    try:
        cmd = json.loads(cmd_json) if cmd_json else {}
        op = cmd.get("op")
        if op == "warmup":
            res = _handle_warmup()
        elif op == "render":
            res = _handle_render(cmd)
        elif op == "render_png":
            res = _handle_render_png(cmd)
        elif op == "event":
            res = _handle_event(cmd)
        elif op == "toolbar":
            res = _handle_toolbar(cmd)
        elif op == "get_state":
            res = {
                "ok": True,
                "toolbarState": _extract_toolbar_state(_STATE.get("manager")),
                "messages": [],
            }
        elif op == "subplots":
            res = _handle_subplots(cmd)
        elif op == "grid":
            res = _handle_grid(cmd)
        elif op == "export_png":
            res = _handle_export_png(cmd)
        elif op == "dispose":
            _dispose_current()
            res = {"ok": True, "messages": []}
        else:
            res = {"ok": False, "error": f"Unknown WebAgg op: {op}", "messages": []}
    except Exception as exc:
        res = {
            "ok": False,
            "error": str(exc),
            "stderr": traceback.format_exc(),
            "messages": [],
        }
    return json.dumps(res)
"##;

const WEBAGG_MODULE_NAME: &str = "_obox_webagg_runtime";

fn ensure_webagg_module<'py>(py: Python<'py>) -> PyResult<Bound<'py, PyAny>> {
    let sys_mod = PyModule::import(py, "sys")?;
    let modules = sys_mod.getattr("modules")?;

    if let Ok(existing) = modules.get_item(WEBAGG_MODULE_NAME) {
        return Ok(existing);
    }

    let types_mod = PyModule::import(py, "types")?;
    let runtime_mod = types_mod.call_method1("ModuleType", (WEBAGG_MODULE_NAME,))?;
    let mod_dict_any = runtime_mod.getattr("__dict__")?;
    let mod_dict = mod_dict_any.cast::<PyDict>()?;

    let c_code = CString::new(WEBAGG_BOOTSTRAP_PY).map_err(|e| {
        pyo3::exceptions::PyRuntimeError::new_err(format!("WebAgg bootstrap NUL error: {e}"))
    })?;
    py.run(c_code.as_c_str(), Some(mod_dict), None)?;
    modules.set_item(WEBAGG_MODULE_NAME, &runtime_mod)?;
    Ok(runtime_mod)
}

/// Dispatches a JSON command to the in-process Matplotlib WebAgg (`backend_webagg_core`) engine.
pub(crate) fn webagg_command_in_python(py: Python<'_>, cmd_json: &str) -> PyResult<String> {
    let embed_dir = std::env::var("OBOX_EMBED_PYTHON_DIR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| option_env!("OBOX_EMBED_PYTHON_DIR").unwrap_or("python/3.14t").to_string());
    let _ = crate::sync_pth_into_sys_path(py, Path::new(&embed_dir));

    let runtime_mod = ensure_webagg_module(py)?;
    let out = runtime_mod.call_method1("dispatch", (cmd_json,))?;
    out.extract::<String>()
}
