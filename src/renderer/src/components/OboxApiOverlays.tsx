import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { InputBoxRequest, ProgressNotificationItem, QuickPickRequest } from '../api/types';
import { useWorkbench } from '../core/ExtensionHost';
import { WorkbenchIcon } from '../core/iconRegistry';
import { RemoteFilePickerModal } from './RemoteFilePickerModal';

function QuickPickOverlay({
  request,
  isZh,
  onResolve,
}: {
  request: QuickPickRequest;
  isZh: boolean;
  onResolve: (item: QuickPickRequest['items'][number] | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [request]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return request.items
      .map((raw) =>
        typeof raw === 'string'
          ? { raw, label: raw, description: undefined, detail: undefined, icon: undefined }
          : { raw, label: raw.label, description: raw.description, detail: raw.detail, icon: raw.icon },
      )
      .filter(
        (item) =>
          !q ||
          item.label.toLowerCase().includes(q) ||
          (item.description ?? '').toLowerCase().includes(q) ||
          (item.detail ?? '').toLowerCase().includes(q),
      );
  }, [query, request]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      onResolve(undefined);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, items.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      onResolve(items[activeIndex].raw);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/50 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !request.options?.ignoreFocusOut) {
          onResolve(undefined);
        }
      }}
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl overflow-hidden flex flex-col">
        {request.options?.title && (
          <div className="px-4 py-2 text-xs font-semibold text-[var(--wb-text-secondary)] border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)]">
            {request.options.title}
          </div>
        )}
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[var(--wb-border)] bg-[var(--wb-input-bg)]">
          <Search className="w-4 h-4 text-[var(--wb-text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              request.options?.placeHolder ??
              (isZh ? '输入关键词筛选选项...' : 'Type to filter items...')
            }
            className="flex-1 bg-transparent text-xs text-[var(--wb-text)] placeholder:text-[var(--wb-text-muted)] outline-none"
          />
        </div>

        <div className="max-h-72 overflow-auto py-1">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--wb-text-muted)]">
              {isZh ? '无匹配选项' : 'No matching items'}
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => onResolve(item.raw)}
                className={`w-full px-3.5 py-2 text-left flex items-start gap-2.5 text-xs transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-[var(--wb-accent-soft)] text-[var(--wb-text)]'
                    : 'text-[var(--wb-text-secondary)] hover:bg-[var(--wb-surface-hover)]'
                }`}
              >
                {item.icon && (
                  <WorkbenchIcon
                    name={item.icon}
                    className="w-4 h-4 text-[var(--wb-accent)] shrink-0 mt-0.5"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--wb-text)] truncate">{item.label}</span>
                    {item.description && (
                      <span className="text-[11px] text-[var(--wb-text-muted)] truncate">
                        {item.description}
                      </span>
                    )}
                  </div>
                  {item.detail && (
                    <div className="text-[11px] text-[var(--wb-text-muted)] truncate mt-0.5">
                      {item.detail}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function InputBoxOverlay({
  request,
  isZh,
  onResolve,
}: {
  request: InputBoxRequest;
  isZh: boolean;
  onResolve: (val: string | undefined) => void;
}) {
  const [value, setValue] = useState(request.options?.value ?? '');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setValue(request.options?.value ?? '');
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [request]);

  const handleConfirm = () => {
    const validationError = request.options?.validateInput?.(value);
    if (validationError) {
      setError(validationError);
      return;
    }
    onResolve(value);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 bg-black/50 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onResolve(undefined);
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--wb-border-strong)] bg-[var(--wb-surface)] shadow-2xl overflow-hidden flex flex-col">
        {request.options?.title && (
          <div className="px-4 py-2 text-xs font-semibold text-[var(--wb-text-secondary)] border-b border-[var(--wb-border)] bg-[var(--wb-titlebar)]">
            {request.options.title}
          </div>
        )}
        <div className="p-4 flex flex-col gap-2.5">
          {request.options?.prompt && (
            <div className="text-xs text-[var(--wb-text-secondary)]">{request.options.prompt}</div>
          )}
          <input
            ref={inputRef}
            type={request.options?.password ? 'password' : 'text'}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onResolve(undefined);
              if (e.key === 'Enter') handleConfirm();
            }}
            placeholder={request.options?.placeHolder}
            className="w-full px-3 py-2 rounded-md border border-[var(--wb-border-strong)] bg-[var(--wb-input-bg)] text-xs text-[var(--wb-text)] outline-none focus:border-[var(--wb-accent)]"
          />
          {error && <div className="text-[11px] text-red-400">{error}</div>}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => onResolve(undefined)}
              className="px-3 py-1.5 text-xs rounded-md border border-[var(--wb-border)] hover:bg-[var(--wb-surface-hover)] cursor-pointer"
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[var(--wb-accent)] text-[var(--wb-accent-fg)] hover:bg-[var(--wb-accent-hover)] cursor-pointer"
            >
              {isZh ? '确认' : 'OK'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProgressStackOverlay({ items }: { items: ProgressNotificationItem[] }) {
  return (
    <div className="fixed bottom-10 left-16 z-40 flex flex-col gap-2 w-80">
      {items.map((item) => (
        <div
          key={item.id}
          className="p-3 rounded-lg border border-[var(--wb-border-strong)] bg-[var(--wb-surface-elevated)] shadow-xl flex flex-col gap-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 text-[var(--wb-accent)] animate-spin shrink-0" />
              <span className="font-medium truncate">{item.title}</span>
            </div>
            {item.cancellable && (
              <button
                type="button"
                onClick={item.cancel}
                className="text-[var(--wb-text-muted)] hover:text-[var(--wb-text)] cursor-pointer"
                aria-label="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {item.message && (
            <div className="text-[11px] text-[var(--wb-text-secondary)] truncate">{item.message}</div>
          )}
          <div className="h-1 rounded-full bg-[var(--wb-border)] overflow-hidden">
            <div
              className="h-full bg-[var(--wb-accent)] transition-all duration-200"
              style={{ width: `${Math.max(12, item.percent ?? 35)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Interactive UI surfaces powering `obox.window.showQuickPick`,
 * `obox.window.showInputBox`, and `obox.window.withProgress`.
 */
export function OboxApiOverlays() {
  const {
    quickPickRequest,
    resolveQuickPick,
    inputBoxRequest,
    resolveInputBox,
    remotePickerRequest,
    resolveRemotePicker,
    electronBridge,
    progressItems,
    locale,
  } = useWorkbench();

  const isZh = locale === 'zh-CN';

  return (
    <>
      {quickPickRequest && (
        <QuickPickOverlay
          request={quickPickRequest}
          isZh={isZh}
          onResolve={resolveQuickPick}
        />
      )}
      {inputBoxRequest && (
        <InputBoxOverlay
          request={inputBoxRequest}
          isZh={isZh}
          onResolve={resolveInputBox}
        />
      )}
      {remotePickerRequest && (
        <RemoteFilePickerModal
          options={remotePickerRequest.options}
          extensionId={remotePickerRequest.options.extensionId}
          onResolve={(res) =>
            resolveRemotePicker(
              res ?? {
                canceled: true,
                paths: [],
                entries: [],
              },
            )
          }
        />
      )}
      {progressItems.length > 0 && <ProgressStackOverlay items={progressItems} />}
    </>
  );
}
