import { useMemo, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export default function ColorStudioApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const [fg, setFg] = useState('#EEF1F6');
  const [bg, setBg] = useState('#181B20');

  const metrics = useMemo(() => {
    const fgRgb = hexToRgb(fg);
    const bgRgb = hexToRgb(bg);
    if (!fgRgb || !bgRgb) return null;
    const l1 = relativeLuminance(fgRgb);
    const l2 = relativeLuminance(bgRgb);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return {
      fgRgb: `rgb(${fgRgb.join(', ')})`,
      ratio,
      aaNormal: ratio >= 4.5,
      aaaNormal: ratio >= 7,
    };
  }, [fg, bg]);

  return (
    <div className="flex flex-col h-full p-4 gap-4 bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-auto">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-[var(--wb-text-secondary)]">
            {isZh ? '前景色 (文本)' : 'Foreground Color'}
          </span>
          <div className="flex items-center gap-2 p-2 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <input
              type="color"
              value={hexToRgb(fg) ? fg : '#ffffff'}
              onChange={(e) => setFg(e.target.value.toUpperCase())}
              className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
            />
            <input
              type="text"
              value={fg}
              onChange={(e) => setFg(e.target.value)}
              className="flex-1 bg-transparent font-mono text-xs outline-none select-text"
            />
          </div>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-[var(--wb-text-secondary)]">
            {isZh ? '背景色 (表面)' : 'Background Color'}
          </span>
          <div className="flex items-center gap-2 p-2 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <input
              type="color"
              value={hexToRgb(bg) ? bg : '#181b20'}
              onChange={(e) => setBg(e.target.value.toUpperCase())}
              className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
            />
            <input
              type="text"
              value={bg}
              onChange={(e) => setBg(e.target.value)}
              className="flex-1 bg-transparent font-mono text-xs outline-none select-text"
            />
          </div>
        </label>
      </div>

      <div
        className="rounded-lg border border-[var(--wb-border)] p-6 flex flex-col gap-2"
        style={{ backgroundColor: bg, color: fg }}
      >
        <div className="text-lg font-semibold">
          {isZh ? 'WCAG 对比度实时预览示例' : 'Live WCAG Accessibility Preview'}
        </div>
        <div className="text-xs opacity-90">
          {isZh
            ? '确保正文在深色与浅色主题下均达到 WCAG AA (4.5:1) 或更高对比标准。'
            : 'Ensure body typography meets WCAG AA (4.5:1) or AAA (7.0:1) contrast across workbench themes.'}
        </div>
      </div>

      {metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <div className="text-[var(--wb-text-muted)] mb-1">{isZh ? '对比度' : 'Contrast Ratio'}</div>
            <div className="font-mono text-base font-semibold tabular-nums">
              {metrics.ratio.toFixed(2)} : 1
            </div>
          </div>
          <div className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <div className="text-[var(--wb-text-muted)] mb-1">WCAG AA (4.5)</div>
            <div className={`font-semibold ${metrics.aaNormal ? 'text-emerald-500' : 'text-red-400'}`}>
              {metrics.aaNormal ? 'Pass' : 'Fail'}
            </div>
          </div>
          <div className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <div className="text-[var(--wb-text-muted)] mb-1">WCAG AAA (7.0)</div>
            <div className={`font-semibold ${metrics.aaaNormal ? 'text-emerald-500' : 'text-amber-500'}`}>
              {metrics.aaaNormal ? 'Pass' : 'Fail'}
            </div>
          </div>
          <div className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)]">
            <div className="text-[var(--wb-text-muted)] mb-1">RGB</div>
            <div className="font-mono text-[11px] truncate">{metrics.fgRgb}</div>
          </div>
        </div>
      )}
    </div>
  );
}
