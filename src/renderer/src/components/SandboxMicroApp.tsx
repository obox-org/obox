import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useObox } from '../core/ExtensionHost';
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
  const obox = useObox();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const enhancedHtml = useMemo(
    () => (app.inlineHtml ? injectOboxShim(app.inlineHtml) : undefined),
    [app.inlineHtml],
  );

  const syncHostContext = useCallback(() => {
    postSandboxHostContext(iframeRef.current?.contentWindow, app, theme, locale, transparent);
  }, [app, locale, theme, transparent]);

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
  }, [app.extensionId, app.id, obox]);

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
