import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DynamicStatusBarRecord,
  InputBoxOptions,
  InputBoxRequest,
  ProgressNotificationItem,
  ProgressOptions,
  QuickPickItem,
  QuickPickOptions,
  QuickPickRequest,
  RemoteOpenDialogOptions,
  RemoteOpenDialogResult,
  RemotePickerRequest,
} from '../../api/types';
import type { WorkbenchToast } from '../types';

const MAX_CONCURRENT_TOASTS = 4;

export function useOverlaysState() {
  const [toasts, setToasts] = useState<WorkbenchToast[]>([]);
  const [dynamicStatusBarItems, setDynamicStatusBarItems] = useState<DynamicStatusBarRecord[]>([]);
  const [quickPickRequest, setQuickPickRequest] = useState<QuickPickRequest | null>(null);
  const [inputBoxRequest, setInputBoxRequest] = useState<InputBoxRequest | null>(null);
  const [remotePickerRequest, setRemotePickerRequest] = useState<RemotePickerRequest | null>(null);
  const [progressItems, setProgressItems] = useState<ProgressNotificationItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearToastTimer = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearToastTimer(id);
      setToasts((prev) => {
        const target = prev.find((item) => item.id === id);
        if (target?.onAction) target.onAction(undefined);
        return prev.filter((item) => item.id !== id);
      });
    },
    [clearToastTimer],
  );

  const notify = useCallback(
    (message: string, tone: WorkbenchToast['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const keep = prev.slice(-(MAX_CONCURRENT_TOASTS - 1));
        const dropped = prev.slice(0, Math.max(0, prev.length - keep.length));
        for (const item of dropped) clearToastTimer(item.id);
        return [...keep, { id, message, tone }];
      });
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3400);
      toastTimersRef.current.set(id, timer);
    },
    [clearToastTimer],
  );

  const showInteractiveMessage = useCallback(
    (tone: 'info' | 'warning' | 'error', message: string, actions: string[]) => {
      return new Promise<string | undefined>((resolve) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        let settled = false;
        const finish = (picked: string | undefined) => {
          if (settled) return;
          settled = true;
          clearToastTimer(id);
          setToasts((prev) => prev.filter((item) => item.id !== id));
          resolve(picked);
        };

        setToasts((prev) => {
          const keep = prev.slice(-(MAX_CONCURRENT_TOASTS - 1));
          const dropped = prev.slice(0, Math.max(0, prev.length - keep.length));
          for (const item of dropped) clearToastTimer(item.id);
          return [
            ...keep,
            {
              id,
              message,
              tone,
              actions: actions.length > 0 ? actions : undefined,
              onAction: finish,
            },
          ];
        });

        if (actions.length === 0) {
          const timer = setTimeout(() => finish(undefined), 3600);
          toastTimersRef.current.set(id, timer);
        }
      });
    },
    [clearToastTimer],
  );

  const openQuickPick = useCallback(
    <T extends QuickPickItem | string>(items: readonly T[], options?: QuickPickOptions) =>
      new Promise<T | undefined>((resolve) => {
        setQuickPickRequest({
          items: [...items],
          options,
          resolve: (picked) => resolve(picked as T | undefined),
        });
      }),
    [],
  );

  const resolveQuickPick = useCallback((item: QuickPickItem | string | undefined) => {
    setQuickPickRequest((prev) => {
      if (prev) prev.resolve(item);
      return null;
    });
  }, []);

  const openInputBox = useCallback(
    (options?: InputBoxOptions) =>
      new Promise<string | undefined>((resolve) => {
        setInputBoxRequest({ options, resolve });
      }),
    [],
  );

  const resolveInputBox = useCallback((value: string | undefined) => {
    setInputBoxRequest((prev) => {
      if (prev) prev.resolve(value);
      return null;
    });
  }, []);

  const openRemotePicker = useCallback(
    (options?: RemoteOpenDialogOptions) =>
      new Promise<RemoteOpenDialogResult>((resolve) => {
        setRemotePickerRequest({ options: options ?? {}, resolve });
      }),
    [],
  );

  const resolveRemotePicker = useCallback((result: RemoteOpenDialogResult) => {
    setRemotePickerRequest((prev) => {
      if (prev) prev.resolve(result);
      return null;
    });
  }, []);

  const beginProgress = useCallback((options: ProgressOptions, onCancel: () => void) => {
    const id = `prog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setProgressItems((prev) => [
      ...prev,
      {
        id,
        title: options.title ?? 'Working...',
        percent: 0,
        cancellable: options.cancellable,
        cancel: onCancel,
      },
    ]);
    return {
      id,
      report: (value: { message?: string; increment?: number }) => {
        setProgressItems((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  message: value.message ?? item.message,
                  percent:
                    typeof value.increment === 'number'
                      ? Math.min(100, (item.percent ?? 0) + value.increment)
                      : item.percent,
                }
              : item,
          ),
        );
      },
      end: () => {
        setProgressItems((prev) => prev.filter((item) => item.id !== id));
      },
    };
  }, []);

  const upsertStatusBarItem = useCallback((record: DynamicStatusBarRecord) => {
    setDynamicStatusBarItems((prev) => [...prev.filter((item) => item.id !== record.id), record]);
  }, []);

  const removeStatusBarItem = useCallback((id: string) => {
    setDynamicStatusBarItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return {
    toasts,
    notify,
    dismissToast,
    showInteractiveMessage,
    dynamicStatusBarItems,
    upsertStatusBarItem,
    removeStatusBarItem,
    quickPickRequest,
    openQuickPick,
    resolveQuickPick,
    inputBoxRequest,
    openInputBox,
    resolveInputBox,
    remotePickerRequest,
    openRemotePicker,
    resolveRemotePicker,
    progressItems,
    beginProgress,
  };
}
