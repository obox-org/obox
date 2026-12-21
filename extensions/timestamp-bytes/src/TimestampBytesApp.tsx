import { Clock } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

export function StatusBarWidget({
  use24Hour = true,
  onAction,
}: {
  use24Hour?: boolean;
  onAction?: () => void;
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const formatted = now.toLocaleTimeString(undefined, {
    hour12: !use24Hour,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <button
      type="button"
      onClick={onAction}
      className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] transition-colors font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
    >
      <Clock className="w-3 h-3" />
      <span>{formatted}</span>
    </button>
  );
}

export default function TimestampBytesApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const [unixSec, setUnixSec] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [bytesInput, setBytesInput] = useState('1048576');

  const parsedDate = (() => {
    const num = Number(unixSec.trim());
    if (!Number.isFinite(num)) return null;
    const ms = Math.abs(num) > 1e11 ? num : num * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  })();

  const byteNum = Number(bytesInput);
  const validBytes = Number.isFinite(byteNum) && byteNum >= 0;

  return (
    <div className="flex flex-col h-full p-4 gap-5 bg-[var(--wb-bg)] text-[var(--wb-text)] overflow-auto">
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">{isZh ? 'Unix 时间戳换算' : 'Unix Timestamp Converter'}</h3>
          <button
            type="button"
            onClick={() => setUnixSec(String(Math.floor(Date.now() / 1000)))}
            className="px-2.5 py-1 text-xs rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
          >
            {isZh ? '填入当前时间' : 'Set Now'}
          </button>
        </div>

        <input
          type="text"
          value={unixSec}
          onChange={(e) => setUnixSec(e.target.value)}
          placeholder="1765980000"
          className="px-3 py-2 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] font-mono text-xs outline-none focus:border-[var(--wb-accent)] select-text"
        />

        <div className="divide-y divide-[var(--wb-border)] rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] text-xs">
          <div className="px-3.5 py-2.5 flex justify-between gap-4">
            <span className="text-[var(--wb-text-secondary)]">ISO 8601 (UTC)</span>
            <span className="font-mono tabular-nums select-text">
              {parsedDate ? parsedDate.toISOString() : '—'}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-4">
            <span className="text-[var(--wb-text-secondary)]">{isZh ? '本地时间' : 'Local Time'}</span>
            <span className="font-mono tabular-nums select-text">
              {parsedDate ? parsedDate.toLocaleString() : '—'}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between gap-4">
            <span className="text-[var(--wb-text-secondary)]">{isZh ? '毫秒时间戳' : 'Milliseconds'}</span>
            <span className="font-mono tabular-nums select-text">
              {parsedDate ? parsedDate.getTime() : '—'}
            </span>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 pt-3 border-t border-[var(--wb-border)]">
        <h3 className="text-sm font-semibold">{isZh ? '字节容量换算 (IEC / SI)' : 'Byte Storage Converter'}</h3>
        <div className="flex items-center gap-2">
          <input
            type="number"
            value={bytesInput}
            onChange={(e) => setBytesInput(e.target.value)}
            className="flex-1 px-3 py-2 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] font-mono text-xs outline-none focus:border-[var(--wb-accent)] select-text"
          />
          <span className="text-xs text-[var(--wb-text-secondary)] font-mono">Bytes</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            ['KB (10³)', validBytes ? (byteNum / 1e3).toFixed(2) : '—'],
            ['KiB (2¹⁰)', validBytes ? (byteNum / 1024).toFixed(2) : '—'],
            ['MB (10⁶)', validBytes ? (byteNum / 1e6).toFixed(4) : '—'],
            ['MiB (2²⁰)', validBytes ? (byteNum / 1048576).toFixed(4) : '—'],
          ].map(([unit, value]) => (
            <div
              key={unit}
              className="p-3 rounded-lg border border-[var(--wb-border)] bg-[var(--wb-surface)] flex flex-col gap-1"
            >
              <span className="text-[11px] text-[var(--wb-text-muted)]">{unit}</span>
              <span className="font-mono text-sm font-semibold tabular-nums select-text">{value}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
