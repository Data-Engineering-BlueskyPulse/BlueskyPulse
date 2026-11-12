import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ToastContext, type ToastApi } from './toast-context';

type Toast = { id: number; kind: 'success' | 'error'; message: string };

const VISIBLE_LIMIT = 3;
const DISMISS_AFTER_MS = { success: 5000, error: 8000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const region = useRef<HTMLDivElement>(null);
  const nextId = useRef(0);

  const dismiss = useCallback(
    (id: number) =>
      setToasts((current) => current.filter((toast) => toast.id !== id)),
    [],
  );
  const api = useMemo<ToastApi>(() => {
    const show = (kind: Toast['kind'], message: string) => {
      const id = nextId.current++;
      setToasts((current) => [
        ...current.slice(1 - VISIBLE_LIMIT),
        { id, kind, message },
      ]);
    };
    return {
      success: (message) => show('success', message),
      error: (message) => show('error', message),
    };
  }, []);

  // A modal dialog covers normal page content. Showing the region as a popover
  // again after each new toast puts it above a dialog that is already open.
  const newestId = toasts.at(-1)?.id;
  useEffect(() => {
    const element = region.current;
    if (!element || typeof element.showPopover !== 'function') return;
    if (element.matches(':popover-open')) element.hidePopover();
    if (newestId !== undefined) element.showPopover();
  }, [newestId]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        ref={region}
        className="toast-region"
        popover="manual"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = setTimeout(
      () => onDismiss(toast.id),
      DISMISS_AFTER_MS[toast.kind],
    );
    return () => clearTimeout(timer);
  }, [toast.id, toast.kind, onDismiss]);
  return (
    <div
      className={`toast toast-${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
    >
      <p>{toast.message}</p>
      <button
        type="button"
        className="toast-dismiss"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
