# obox Python 3.14t、Rust 中间件调用 PyO3 (`.pyd`) 与 Matplotlib WebAgg 渲染架构

## 1. 整体架构（零 Pyodide，纯本地离线）

obox 在桌面端通过 **Rust N-API 中间件 (`libs/napi`) 直接在进程内动态加载并调用 `obox_py.pyd` / `obox_py.so` (`libs/py`)**，驱动内嵌的 **Python 3.14t (Free-Threaded)** 运行时；当运行包含 `matplotlib` 的可视化代码时，由 `obox_py.pyd` 内部直接驱动原生 **Matplotlib WebAgg (`matplotlib.backends.backend_webagg_core`)** 引擎并将帧与交互事件桥接至前端 HTML5 `<canvas>`，**完全不依赖 Pyodide 或任何远端 CDN 资源**：

```text
Extension / React App (@obox/api: obox.python)
  │
  ├── 通用 Python / NumPy / Pandas 执行
  │     └── Electron IPC (py:exec) → src/main/python/pyRuntime.ts
  │           └── Rust N-API 中间件 (libs/napi: py_bridge.rs → pyExecPydAsync)
  │                 └── 动态加载 python314t.dll / libpython3.14t + libs/py/dist/obox_py.pyd
  │                       └── C-ABI obox_py_exec_from_pth() → 内嵌 Python 3.14t
  │
  └── 交互式 Matplotlib 渲染 (matplotlib / plt / mpl_toolkits)
        └── src/renderer/src/core/webaggMplEngine.ts (WebAgg HTML5 <canvas> + 橡皮筋缩放层)
              └── Electron IPC (py:webagg) → Rust N-API 中间件 (pyWebaggPydAsync)
                    └── obox_py.pyd: obox_py_webagg_from_pth() → libs/py/src/webagg.rs
                          └── matplotlib.backends.backend_webagg_core (FigureCanvasWebAggCore + FigureManagerWebAgg)
                                ├── 进程内 _OboxWebAggSocket 适配（无需 Tornado / HTTP 服务器）
                                ├── 完整 WebAgg 协议 (image_mode full/diff PNG 帧、rubberband、cursor、坐标 message)
                                └── 自绘完整 Matplotlib 工具栏 (Home/Back/Forward/Pan/Zoom/Subplots/Grid/Theme/Save)
```

## 2. 内嵌 Python 3.14t 环境 (`python/3.14t/`)

项目直接集成官方 **Python 3.14t (Free-Threaded)** embeddable 运行时（不依赖系统 Python），包含：
- 核心动态库与标准库：`python314t.dll` / `libpython3.14t.so` / `libpython3.14t.dylib`、`python314.zip` 与标准库；
- 路径隔离文件：`python314t._pth`（纯文本路径配置，强制隔离模式）；
- 预装科学计算包：`numpy`、`pandas`、`matplotlib` 及其全部本地依赖；
- 安装包打包：`electron-builder.yml` 通过 `extraResources` 将 `python/3.14t/` 与 `libs/py/dist/` 打入桌面安装包资源目录。

## 3. Rust 中间件 (`libs/napi`) 与 PyO3 模块 (`libs/py`)

- **`libs/napi/src/py_bridge.rs`**：Rust N-API 中间件，按平台预加载 `python314t.dll`（Windows）或 `libpython3.14t.so`/`libpython3.14t.dylib`（`RTLD_NOW | RTLD_GLOBAL`），再动态加载 `obox_py.pyd` / `obox_py.so`，在 libuv 异步工作线程中直接调用 C-ABI 接口：
  - `obox_py_exec_from_pth`
  - `obox_py_runtime_info_from_pth`
  - `obox_py_webagg_from_pth`
  - `obox_py_free_string`
- **`libs/py/src/embed.rs`**：基于 `pyo3::ffi` 的 `PyConfig_InitIsolatedConfig` + `Py_InitializeFromConfig`，读取 `python314t._pth` 与嵌入式目录结构在进程内初始化隔离态 Python 3.14t（即使打包后移除 `python.exe` 也可正常运行）。
- **`libs/py/src/webagg.rs`**：内置无 Tornado 依赖的 Matplotlib WebAgg 核心桥接层，支持 `render`、`event`、`toolbar`、`subplots`、`grid`、`get_state`、`export_png` 命令，并在同一次调用内自动合并返回 `image_mode` + 差异/全量 PNG 帧。

## 4. 示例扩展 ([matplotlib-studio](https://github.com/obox-org/matplotlib-studio))

内置 8 类 NumPy / Pandas / Matplotlib 交互式图表示例（折线置信区间、分组柱状误差棒、气泡散点拟合、2×2 多子图仪表盘、Pandas 相关系数热力图、极坐标雷达图、小提琴分布图、3D 曲面图），全程经由 Rust 中间件调用 `obox_py.pyd` + Matplotlib WebAgg 渲染。
