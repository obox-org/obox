import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useWorkbench } from '../core/ExtensionHost';
import { resolveFontFamilyCss } from '../core/themes';
import type { AppContribution, LocaleCode, ThemeContribution } from '../core/types';
import { dispatchSandboxRpc, injectOboxShim, postSandboxHostContext } from './sandboxRpc';

export function SandboxMicroApp({
  app,
  theme,
  locale,
  transparent = false,
}: {
  app: AppContribution;
  theme: ThemeContribution;
  locale: LocaleCode;
  transparent?: boolean;
}) {
  const { oboxApi: obox, electronBridge, settings } = useWorkbench();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fontFamilyCss = resolveFontFamilyCss(settings['workbench.fontFamily']);
  const fontSize = settings['workbench.fontSize'];

  const enhancedHtml = useMemo(
    () => (app.inlineHtml ? injectOboxShim(app.inlineHtml) : undefined),
    [app.inlineHtml],
  );

  const syncHostContext = useCallback(() => {
    postSandboxHostContext(iframeRef.current?.contentWindow, app, theme, locale, transparent, {
      fontFamilyCss,
      fontSize,
    });
  }, [app, fontFamilyCss, fontSize, locale, theme, transparent]);

  useEffect(() => {
    syncHostContext();
  }, [syncHostContext]);

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow || event.source !== contentWindow) return;

      const data = event.data as
        | { type?: string; requestId?: string; method?: string; args?: unknown[] }
        | undefined;
      if (!data || data.type !== 'obox:rpc' || !data.requestId || !data.method) return;

      const args = Array.isArray(data.args) ? data.args : [];
      try {
        const result = await dispatchSandboxRpc(obox, data.method, args, {
          extensionId: app.extensionId || app.id,
          electronBridge,
        });
        contentWindow.postMessage(
          { type: 'obox:rpc:result', requestId: data.requestId, result },
          '*',
        );
      } catch (err) {
        contentWindow.postMessage(
          {
            type: 'obox:rpc:result',
            requestId: data.requestId,
            error: err instanceof Error ? err.message : String(err),
          },
          '*',
        );
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [app.extensionId, app.id, electronBridge, obox]);

  // Forward bottom-right notification action events to the extension micro-frontend
  useEffect(() => {
    const disp = obox.window.onDidNotificationAction((event) => {
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow) return;
      const extId = app.extensionId || app.id;
      if (event.source && event.source !== extId) return;
      contentWindow.postMessage({ type: 'obox:notification:action', event }, '*');
    });
    return () => disp.dispose();
  }, [app.extensionId, app.id, obox]);

  // Forward `obox:app-activated` notifications (e.g., from `obox://` deep links or `obox.apps.open`)
  // so an already-open micro-frontend can switch views immediately without polling.
  useEffect(() => {
    const forwardActivation = (targetAppId: string) => {
      if (targetAppId !== app.id) return;
      const contentWindow = iframeRef.current?.contentWindow;
      if (!contentWindow) return;
      contentWindow.postMessage({ type: 'obox:app-activated', appId: app.id }, '*');
    };

    const onCustomEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ appId?: string }>).detail;
      if (detail?.appId) forwardActivation(detail.appId);
    };
    window.addEventListener('obox:app-activated', onCustomEvent);

    const unsubChildMsg = electronBridge.onChildWindowMessage?.((message) => {
      if (!message || typeof message !== 'object') return;
      const payload = message as { type?: string; appId?: string };
      if (payload.type === 'obox:app-activated' && payload.appId) {
        forwardActivation(payload.appId);
      }
    });

    return () => {
      window.removeEventListener('obox:app-activated', onCustomEvent);
      unsubChildMsg?.();
    };
  }, [app.id, electronBridge]);

  // Release sandboxed iframe DOM, canvases, decoded images, and JS heap promptly on unmount/switch
  useEffect(() => {
    const iframeEl = iframeRef.current;
    return () => {
      if (!iframeEl) return;
      try {
        iframeEl.srcdoc = '';
        iframeEl.src = 'about:blank';
      } catch {
        // Ignore cross-origin or detached iframe cleanup error
      }
    };
  }, [app.id, app.localBundleUrl, enhancedHtml, app.remoteUrl]);

  const title = typeof app.name === 'string' ? app.name : app.id;
  const iframeClass = transparent
    ? 'w-full h-full border-0 bg-transparent'
    : 'w-full h-full border-0 bg-[var(--wb-bg)]';
  const iframeStyle = transparent
    ? ({ background: 'transparent', colorScheme: 'normal' } as const)
    : undefined;

  if (app.localBundleUrl) {
    return (
      <iframe
        ref={iframeRef}
        title={title}
        src={app.localBundleUrl}
        sandbox="allow-scripts allow-same-origin allow-forms"
        allow="autoplay"
        onLoad={syncHostContext}
        className={iframeClass}
        style={iframeStyle}
      />
    );
  }

  if (enhancedHtml) {
    return (
      <iframe
        ref={iframeRef}
        title={title}
        srcDoc={enhancedHtml}
        sandbox="allow-scripts allow-forms"
        allow="autoplay"
        onLoad={syncHostContext}
        className={iframeClass}
        style={iframeStyle}
      />
    );
  }

  if (app.remoteUrl) {
    return (
      <iframe
        ref={iframeRef}
        title={title}
        src={app.remoteUrl}
        sandbox="allow-scripts allow-same-origin allow-forms"
        allow="autoplay"
        onLoad={syncHostContext}
        className={iframeClass}
        style={iframeStyle}
      />
    );
  }

  return (
    <div className="h-full flex items-center justify-center p-6 text-xs text-[var(--wb-text-muted)]">
      No micro-frontend entry defined for {app.id}
    </div>
  );
}
