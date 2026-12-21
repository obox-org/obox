import {
  AlertCircle,
  Code2,
  Loader2,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useObox,
  useWorkbench,
  type MicroAppProps,
  type MplLoadProgress,
  type MplSubplotParams,
  type MplToolbarMode,
} from '@obox/api';
import { CHART_PRESETS } from './chartPresets';
import { MatplotlibToolbar } from './MatplotlibToolbar';

const INITIAL_SUBPLOTS: MplSubplotParams = {
  left: 0.125,
  right: 0.9,
  bottom: 0.11,
  top: 0.88,
  wspace: 0.2,
  hspace: 0.2,
};

export default function MatplotlibStudioApp({ locale }: MicroAppProps) {
  const obox = useObox();
  const { activeTheme, notify } = useWorkbench();
  const isZh = locale === 'zh-CN';

  const [selectedPresetId, setSelectedPresetId] = useState<string>(CHART_PRESETS[0].id);
  const [code, setCode] = useState<string>(CHART_PRESETS[0].code);
  const [classicTheme, setClassicTheme] = useState<boolean>(false);
  const [showEditor, setShowEditor] = useState<boolean>(true);
  const [gridEnabled, setGridEnabled] = useState<boolean>(true);

  const [progress, setProgress] = useState<MplLoadProgress>({ stage: 'idle', message: '' });
  const [running, setRunning] = useState<boolean>(false);
  const [hasFigure, setHasFigure] = useState<boolean>(false);
  const [toolbarMode, setToolbarMode] = useState<MplToolbarMode>('none');
  const [canBack, setCanBack] = useState<boolean>(false);
  const [canForward, setCanForward] = useState<boolean>(false);
  const [subplots, setSubplots] = useState<MplSubplotParams>(INITIAL_SUBPLOTS);
  const [coordinates, setCoordinates] = useState<string>('');
  const [stdout, setStdout] = useState<string>('');
  const [stderr, setStderr] = useState<string>('');
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [backendLabel, setBackendLabel] = useState<string>('Rust PyO3 (.pyd) · WebAgg');

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const renderSeqRef = useRef<number>(0);

  const activePreset = useMemo(
    () => CHART_PRESETS.find((p) => p.id === selectedPresetId) ?? CHART_PRESETS[0],
    [selectedPresetId],
  );

  useEffect(() => {
    return obox.python.matplotlib.onLoadProgress((p) => setProgress(p));
  }, [obox]);

  const executeCode = useCallback(
    async (scriptText: string, useClassic: boolean) => {
      const seq = ++renderSeqRef.current;
      setRunning(true);
      setStderr('');

      try {
        const usesMpl = obox.python.usesMatplotlib(scriptText);

        // Non-matplotlib scripts go directly through obox.python.exec -> libs/py (Rust PyO3 .pyd exec)
        if (!usesMpl) {
          const res = await obox.python.exec(scriptText);
          if (seq !== renderSeqRef.current) return;
          setBackendLabel(res.runtime);
          setStdout(res.stdout || res.resultRepr || '');
          setStderr(res.stderr || res.error || '');
          setDurationMs(res.durationMs);
          setHasFigure(false);
          setRunning(false);
          return;
        }

        // Matplotlib scripts render interactively via Rust middleware -> obox_py.pyd -> Matplotlib WebAgg
        if (!canvasHostRef.current) return;
        setBackendLabel('Rust PyO3 (.pyd) · WebAgg');

        const themePayload = useClassic
          ? ({ classic: true } as const)
          : {
              dark: activeTheme.type === 'dark',
              bg: activeTheme.tokens.bg,
              surface: activeTheme.tokens.surface,
              text: activeTheme.tokens.text,
              muted: activeTheme.tokens.textMuted,
              border: activeTheme.tokens.borderStrong,
              accent: activeTheme.tokens.accent,
            };

        const res = await obox.python.matplotlib.renderToCanvas({
          code: scriptText,
          container: canvasHostRef.current,
          theme: themePayload,
          onCoordinatesChange: (msg) => setCoordinates(msg),
          onToolbarStateChange: (state) => {
            setToolbarMode(state.mode);
            setCanBack(state.canBack);
            setCanForward(state.canForward);
            setSubplots(state.subplots);
          },
        });

        if (seq !== renderSeqRef.current) return;
        setStdout(res.stdout);
        setStderr(res.stderr || res.error || '');
        setDurationMs(res.durationMs);
        setHasFigure(res.figureCount > 0);
        setSubplots(res.subplots);
        setToolbarMode('none');
        setCanBack(false);
        setCanForward(false);
      } catch (err) {
        if (seq !== renderSeqRef.current) return;
        setStderr(err instanceof Error ? err.message : String(err));
      } finally {
        if (seq === renderSeqRef.current) {
          setRunning(false);
        }
      }
    },
    [activeTheme, obox],
  );

  // Auto-render on mount, preset switch, or theme toggle
  useEffect(() => {
    void executeCode(code, classicTheme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPresetId, classicTheme, activeTheme.id]);

  const handleSelectPreset = (presetId: string) => {
    const preset = CHART_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setCode(preset.code);
    setCoordinates('');
  };

  const handleToolbarAction = async (action: 'home' | 'back' | 'forward' | 'pan' | 'zoom') => {
    try {
      const state = await obox.python.matplotlib.toolbarAction(action);
      setToolbarMode(state.mode);
      setCanBack(state.canBack);
      setCanForward(state.canForward);
      setSubplots(state.subplots);
    } catch (err) {
      setStderr(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubplotsChange = async (next: MplSubplotParams) => {
    setSubplots(next);
    try {
      const state = await obox.python.matplotlib.adjustSubplots(next);
      setSubplots(state.subplots);
    } catch {
      // Ignore intermediate slider adjustment errors
    }
  };

  const handleToggleGrid = async () => {
    const next = !gridEnabled;
    setGridEnabled(next);
    try {
      await obox.python.matplotlib.toggleGrid(next);
    } catch {
      // Ignore if figure is not ready
    }
  };

  const handleSavePng = async () => {
    try {
      const b64 = await obox.python.matplotlib.exportPngBase64(200);
      if (!b64) return;
      const link = document.createElement('a');
      link.href = `data:image/png;base64,${b64}`;
      link.download = `obox-${selectedPresetId}.png`;
      link.click();
      notify(isZh ? `已保存高清图表：obox-${selectedPresetId}.png` : `Saved obox-${selectedPresetId}.png`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const presetTitle = (p: (typeof CHART_PRESETS)[number]) =>
    p.title[locale] ?? p.title['en-US'];
  const presetDesc = (p: (typeof CHART_PRESETS)[number]) =>
    p.description[locale] ?? p.description['en-US'];

  return (
    <div className="h-full flex bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-hidden">
      {/* Left Gallery Sidebar */}
      <aside className="w-64 lg:w-72 shrink-0 flex flex-col border-r border-[var(--wb-border)] bg-[var(--wb-sidebar)]">
        <div className="p-3.5 border-b border-[var(--wb-border)]">
          <div className="text-xs font-semibold text-[var(--wb-text)]">
            {isZh ? 'Matplotlib 示例图表库' : 'Matplotlib Chart Gallery'}
          </div>
          <div className="text-[11px] text-[var(--wb-text-muted)] mt-1">
            {isZh
              ? 'Python 3.14t (Rust PyO3 .pyd) · Matplotlib WebAgg'
              : 'Python 3.14t (Rust PyO3 .pyd) · Matplotlib WebAgg'}
          </div>
        </div>

        <div className="flex-1 overflow-auto divide-y divide-[var(--wb-border)]">
          {CHART_PRESETS.map((preset) => {
            const active = preset.id === selectedPresetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                  active ? 'bg-[var(--wb-accent-soft)]' : 'hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--wb-text)] truncate">
                    {presetTitle(preset)}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--wb-accent)] shrink-0">
                    {preset.tag}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--wb-text-muted)] line-clamp-1 mt-0.5">
                  {presetDesc(preset)}
                </p>
              </button>
            );
          })}
        </div>

        <div className="p-3 border-t border-[var(--wb-border)] bg-[var(--wb-titlebar)] text-[11px] text-[var(--wb-text-muted)] flex items-center justify-between gap-2">
          <span className="font-mono truncate">{backendLabel}</span>
          {durationMs !== null && (
            <span className="font-mono tabular-nums shrink-0">{durationMs}ms</span>
          )}
        </div>
      </aside>

      {/* Main Canvas + Custom Toolbar + Script Console */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Custom-drawn Full Matplotlib Toolbar */}
        <MatplotlibToolbar
          mode={toolbarMode}
          canBack={canBack}
          canForward={canForward}
          gridEnabled={gridEnabled}
          classicTheme={classicTheme}
          subplots={subplots}
          coordinates={coordinates}
          busy={running}
          hasFigure={hasFigure}
          isZh={isZh}
          onAction={(act) => void handleToolbarAction(act)}
          onSubplotsChange={(next) => void handleSubplotsChange(next)}
          onToggleGrid={() => void handleToggleGrid()}
          onToggleTheme={() => setClassicTheme((v) => !v)}
          onSavePng={() => void handleSavePng()}
        />

        {/* Interactive HTML5 Canvas Area */}
        <div className="flex-1 min-h-0 relative overflow-auto p-4 flex items-center justify-center bg-[var(--wb-bg)]">
          {(running || progress.stage === 'loading-runtime' || progress.stage === 'loading-packages') && (
            <div className="absolute inset-0 z-10 bg-[var(--wb-bg)]/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2.5 text-xs text-[var(--wb-text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--wb-accent)]" />
              <span>
                {progress.stage === 'loading-runtime' || progress.stage === 'loading-packages'
                  ? progress.message
                  : isZh
                    ? `正在渲染「${presetTitle(activePreset)}」...`
                    : `Rendering "${presetTitle(activePreset)}"...`}
              </span>
            </div>
          )}

          {progress.stage === 'error' && !running ? (
            <div className="max-w-md p-5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-400 flex flex-col items-center gap-3 text-center">
              <AlertCircle className="w-6 h-6" />
              <div>{progress.message}</div>
              <button
                type="button"
                onClick={() => void executeCode(code, classicTheme)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {isZh ? '重试加载' : 'Retry'}
              </button>
            </div>
          ) : (
            <div
              ref={canvasHostRef}
              className="w-full flex items-center justify-center min-h-[300px]"
            />
          )}
        </div>

        {/* Collapsible Python Script Editor & Output Drawer */}
        <div className="shrink-0 border-t border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col">
          <div className="h-9 px-3 flex items-center justify-between gap-2 border-b border-[var(--wb-border)]">
            <button
              type="button"
              onClick={() => setShowEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)] cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-[var(--wb-accent)]" />
              <span>{isZh ? 'Python 脚本 & 终端输出' : 'Python Script & Output'}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => void executeCode(code, classicTheme)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Play className="w-3 h-3" />
                {isZh ? '运行 (Ctrl+Enter)' : 'Run (Ctrl+Enter)'}
              </button>
            </div>
          </div>

          {showEditor && (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] h-48 divide-y lg:divide-y-0 lg:divide-x divide-[var(--wb-border)]">
              <textarea
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void executeCode(code, classicTheme);
                  }
                }}
                spellCheck={false}
                className="w-full h-full p-3 bg-[var(--wb-input-bg)] font-mono text-xs leading-5 text-[var(--wb-text)] outline-none resize-none select-text"
              />

              <div className="h-full overflow-auto p-3 bg-[var(--wb-bg)] font-mono text-[11px] leading-5 flex flex-col gap-2 select-text">
                <div className="flex items-center gap-1.5 text-[var(--wb-text-muted)] font-sans text-[11px]">
                  <Terminal className="w-3 h-3" />
                  <span>stdout / stderr</span>
                </div>
                {stderr ? (
                  <pre className="text-red-400 whitespace-pre-wrap m-0">{stderr}</pre>
                ) : stdout ? (
                  <pre className="text-[var(--wb-text-secondary)] whitespace-pre-wrap m-0">
                    {stdout}
                  </pre>
                ) : (
                  <span className="text-[var(--wb-text-muted)]">
                    {isZh ? '无控制台输出。' : 'No console output.'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
