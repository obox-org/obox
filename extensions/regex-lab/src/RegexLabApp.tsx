import { useMemo, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

const PRESETS = [
  { label: 'Email', pattern: '([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})', flags: 'g' },
  { label: 'SemVer', pattern: 'v?(\\d+)\\.(\\d+)\\.(\\d+)(?:-[a-zA-Z0-9.]+)?', flags: 'g' },
  { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', flags: 'g' },
  { label: 'ISO Date', pattern: '(\\d{4})-(\\d{2})-(\\d{2})', flags: 'g' },
];

export default function RegexLabApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const [pattern, setPattern] = useState(PRESETS[0].pattern);
  const [flags, setFlags] = useState('g');
  const [sample, setSample] = useState(
    'Contact team@obox.dev or release@obox.app before 2026-12-31.\nNodes: 10.0.4.21, 192.168.1.104 (v2.4.1-rc1)',
  );

  const result = useMemo(() => {
    if (!pattern) return { matches: [] as { text: string; index: number; groups: string[] }[], error: '' };
    try {
      const safeFlags = flags.includes('g') ? flags : `${flags}g`;
      const regex = new RegExp(pattern, safeFlags);
      const matches: { text: string; index: number; groups: string[] }[] = [];
      let m: RegExpExecArray | null;
      let guard = 0;
      while ((m = regex.exec(sample)) !== null && guard < 200) {
        guard += 1;
        matches.push({
          text: m[0],
          index: m.index,
          groups: m.slice(1).map((g) => g ?? ''),
        });
        if (m[0].length === 0) regex.lastIndex += 1;
      }
      return { matches, error: '' };
    } catch (err) {
      return {
        matches: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [pattern, flags, sample]);

  const toggleFlag = (f: string) => {
    setFlags((prev) => (prev.includes(f) ? prev.replace(f, '') : `${prev}${f}`));
  };

  return (
    <div className="flex flex-col h-full p-4 gap-3.5 bg-[var(--wb-bg)] text-[var(--wb-text)]">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center flex-1 min-w-[240px] rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] px-3 py-1.5 focus-within:border-[var(--wb-accent)]">
          <span className="text-[var(--wb-text-muted)] font-mono text-xs mr-1">/</span>
          <input
            type="text"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder={isZh ? '输入正则表达式...' : 'Enter regular expression...'}
            className="flex-1 bg-transparent outline-none font-mono text-xs text-[var(--wb-text)] select-text"
          />
          <span className="text-[var(--wb-text-muted)] font-mono text-xs mx-1">/</span>
          <span className="font-mono text-xs text-[var(--wb-accent)]">{flags || '—'}</span>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--wb-surface)] border border-[var(--wb-border)]">
          {['g', 'i', 'm', 's'].map((f) => {
            const active = flags.includes(f);
            return (
              <button
                key={f}
                type="button"
                onClick={() => toggleFlag(f)}
                className={`px-2 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                    : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
                }`}
              >
                {f}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs text-[var(--wb-text-secondary)] flex-wrap">
        <span>{isZh ? '常用预设:' : 'Presets:'}</span>
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => {
              setPattern(p.pattern);
              setFlags(p.flags);
            }}
            className="px-2 py-0.5 rounded border border-[var(--wb-border)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] text-[var(--wb-text)] transition-colors cursor-pointer"
          >
            {p.label}
          </button>
        ))}
        <span className="ml-auto font-mono tabular-nums text-[var(--wb-text-muted)]">
          {result.matches.length} {isZh ? '处匹配' : 'matches'}
        </span>
      </div>

      {result.error && (
        <div className="px-3 py-2 rounded-md border border-red-500/40 bg-red-500/10 text-red-400 text-xs font-mono">
          {result.error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1 min-h-0">
        <div className="flex flex-col gap-1.5 min-h-0">
          <label className="text-xs text-[var(--wb-text-secondary)] font-medium">
            {isZh ? '测试文本' : 'Test Input'}
          </label>
          <textarea
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            spellCheck={false}
            className="flex-1 p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-input-bg)] font-mono text-xs leading-6 resize-none outline-none focus:border-[var(--wb-accent)] select-text"
          />
        </div>

        <div className="flex flex-col gap-1.5 min-h-0">
          <label className="text-xs text-[var(--wb-text-secondary)] font-medium">
            {isZh ? '匹配与捕获组' : 'Matches & Capture Groups'}
          </label>
          <div className="flex-1 overflow-auto rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] divide-y divide-[var(--wb-border)]">
            {result.matches.length === 0 ? (
              <div className="p-4 text-xs text-[var(--wb-text-muted)]">
                {isZh ? '当前无匹配项' : 'No matches found'}
              </div>
            ) : (
              result.matches.map((m, idx) => (
                <div key={`${m.index}-${idx}`} className="px-3 py-2.5 text-xs flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[var(--wb-text)] break-all select-text">{m.text}</span>
                    <span className="font-mono tabular-nums text-[var(--wb-text-muted)] shrink-0">
                      @{m.index}
                    </span>
                  </div>
                  {m.groups.length > 0 && (
                    <div className="text-[11px] font-mono text-[var(--wb-text-secondary)]">
                      {m.groups.map((g, gi) => `$${gi + 1}: ${g}`).join(' · ')}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
