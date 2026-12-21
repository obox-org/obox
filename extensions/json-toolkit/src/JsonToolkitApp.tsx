import { Check, Copy, Eraser, Minimize2, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

const SAMPLE_JSON = `{
  "app": "obox",
  "framework": "electron-vite",
  "extensionsDir": "extensions/{name}.{author}",
  "systemExtensions": ["apps.obox", "extensions.obox", "settings.obox"]
}`;

export default function JsonToolkitApp({ locale }: MicroAppProps) {
  const [input, setInput] = useState(SAMPLE_JSON);
  const [indent, setIndent] = useState<2 | 4>(2);
  const [copied, setCopied] = useState(false);

  const isZh = locale === 'zh-CN';

  const analysis = useMemo(() => {
    if (!input.trim()) {
      return { valid: true, formatted: '', keys: 0, bytes: 0, error: '' };
    }
    try {
      const parsed = JSON.parse(input);
      const countKeys = (val: unknown): number => {
        if (!val || typeof val !== 'object') return 0;
        if (Array.isArray(val)) return val.reduce((acc, item) => acc + countKeys(item), 0);
        return Object.entries(val as Record<string, unknown>).reduce(
          (acc, [, child]) => acc + 1 + countKeys(child),
          0,
        );
      };
      const formatted = JSON.stringify(parsed, null, indent);
      return {
        valid: true,
        formatted,
        keys: countKeys(parsed),
        bytes: new TextEncoder().encode(input).length,
        error: '',
      };
    } catch (err) {
      return {
        valid: false,
        formatted: '',
        keys: 0,
        bytes: new TextEncoder().encode(input).length,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [input, indent]);

  const handleFormat = () => {
    if (analysis.valid && analysis.formatted) setInput(analysis.formatted);
  };

  const handleMinify = () => {
    if (!analysis.valid || !input.trim()) return;
    setInput(JSON.stringify(JSON.parse(input)));
  };

  const handleCopy = async () => {
    if (!input) return;
    await navigator.clipboard.writeText(input);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="flex flex-col h-full p-4 gap-3 bg-[var(--wb-bg)] text-[var(--wb-text)]">
      <div className="flex items-center justify-between gap-3 flex-wrap pb-2 border-b border-[var(--wb-border)]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleFormat}
            disabled={!analysis.valid}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isZh ? '格式化' : 'Format'}
          </button>
          <button
            type="button"
            onClick={handleMinify}
            disabled={!analysis.valid}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            {isZh ? '压缩' : 'Minify'}
          </button>
          <select
            value={indent}
            onChange={(e) => setIndent(Number(e.target.value) as 2 | 4)}
            aria-label="Indentation"
            className="px-2.5 py-1.5 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          >
            <option value={2}>{isZh ? '2 空格缩进' : '2 Spaces'}</option>
            <option value={4}>{isZh ? '4 空格缩进' : '4 Spaces'}</option>
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs text-[var(--wb-text-secondary)]">
          <span className="font-mono tabular-nums">
            {analysis.valid
              ? `${analysis.keys} ${isZh ? '键' : 'keys'} · ${analysis.bytes} B`
              : isZh
                ? '语法错误'
                : 'Syntax Error'}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => setInput('')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
            {isZh ? '清空' : 'Clear'}
          </button>
        </div>
      </div>

      <textarea
        value={input}
        onChange={(e) => setInput(e.target.value)}
        spellCheck={false}
        placeholder={isZh ? '在此粘贴或输入 JSON 数据...' : 'Paste or type JSON payload here...'}
        className="flex-1 w-full p-3.5 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] text-[var(--wb-text)] font-mono text-xs leading-6 resize-none outline-none focus:border-[var(--wb-accent)] select-text"
      />

      {!analysis.valid && (
        <div className="px-3 py-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-400 text-xs font-mono">
          {analysis.error}
        </div>
      )}
    </div>
  );
}
