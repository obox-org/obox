import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MicroAppProps } from '@obox/api';

type Listener = () => void;
const listeners = new Set<Listener>();
let timerState = {
  totalSeconds: 25 * 60,
  remaining: 25 * 60,
  running: false,
};
let intervalRef: ReturnType<typeof setInterval> | null = null;

function emit() {
  listeners.forEach((fn) => fn());
}

function startTick() {
  if (intervalRef) return;
  intervalRef = setInterval(() => {
    if (!timerState.running) return;
    if (timerState.remaining <= 1) {
      timerState = { ...timerState, remaining: 0, running: false };
      if (intervalRef) {
        clearInterval(intervalRef);
        intervalRef = null;
      }
    } else {
      timerState = { ...timerState, remaining: timerState.remaining - 1 };
    }
    emit();
  }, 1000);
}

function useFocusTimerStore() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const cb = () => setTick((t) => t + 1);
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);

  return {
    ...timerState,
    toggle: () => {
      const nextRunning = !timerState.running;
      timerState = {
        ...timerState,
        running: nextRunning,
        remaining: timerState.remaining === 0 ? timerState.totalSeconds : timerState.remaining,
      };
      if (nextRunning) startTick();
      emit();
    },
    reset: (minutes?: number) => {
      const total = (minutes ?? timerState.totalSeconds / 60) * 60;
      timerState = { totalSeconds: total, remaining: total, running: false };
      emit();
    },
  };
}

function formatMMSS(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function StatusBarWidget({ onAction }: { onAction?: () => void }) {
  const store = useFocusTimerStore();
  return (
    <button
      type="button"
      onClick={onAction}
      className="inline-flex items-center gap-1.5 px-2 h-full hover:bg-[var(--wb-surface-hover)] transition-colors font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
    >
      <Timer className="w-3 h-3 text-[var(--wb-accent)]" />
      <span>{formatMMSS(store.remaining)}</span>
    </button>
  );
}

export default function FocusTimerApp({ locale }: MicroAppProps) {
  const isZh = locale === 'zh-CN';
  const store = useFocusTimerStore();
  const progress =
    store.totalSeconds > 0 ? ((store.totalSeconds - store.remaining) / store.totalSeconds) * 100 : 0;

  return (
    <div className="flex flex-col items-center justify-center h-full p-6 gap-6 bg-[var(--wb-bg)] text-[var(--wb-text)]">
      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--wb-surface)] border border-[var(--wb-border)]">
        {[15, 25, 45].map((mins) => (
          <button
            key={mins}
            type="button"
            onClick={() => store.reset(mins)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              store.totalSeconds === mins * 60
                ? 'bg-[var(--wb-accent)] text-[var(--wb-accent-fg)]'
                : 'text-[var(--wb-text-secondary)] hover:text-[var(--wb-text)]'
            }`}
          >
            {mins} {isZh ? '分钟' : 'min'}
          </button>
        ))}
      </div>

      <div className="font-mono text-5xl font-semibold tracking-tight tabular-nums">
        {formatMMSS(store.remaining)}
      </div>

      <div className="w-full max-w-xs h-1.5 rounded-full bg-[var(--wb-surface-elevated)] overflow-hidden">
        <div
          className="h-full bg-[var(--wb-accent)] transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={store.toggle}
          className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] transition-colors cursor-pointer"
        >
          {store.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {store.running ? (isZh ? '暂停' : 'Pause') : isZh ? '开始专注' : 'Start Focus'}
        </button>
        <button
          type="button"
          onClick={() => store.reset()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] hover:bg-[var(--wb-surface-hover)] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {isZh ? '重置' : 'Reset'}
        </button>
      </div>
    </div>
  );
}
