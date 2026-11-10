import { useState, type ReactNode } from 'react';
import { errorMessage } from '../../lib/error-message';
import { ModalDialog } from './ModalDialog';
import { FormFeedback } from './FormFeedback';
import { useToast } from './toast-context';

// Confirms a consequential action; failures stay inside the dialog.
export function ConfirmDialog({
  title,
  confirmLabel,
  successMessage,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  // Announced as a toast once the action succeeds; omit for local-only actions.
  successMessage?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const toast = useToast();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function confirm() {
    setIsBusy(true);
    setError(undefined);
    try {
      await onConfirm();
      if (successMessage) toast.success(successMessage);
      onClose();
    } catch (failure) {
      setError(failure);
      toast.error(errorMessage(failure));
      setIsBusy(false);
    }
  }
  return (
    <ModalDialog title={title} onClose={onClose} hasHeaderClose={false}>
      <div className="modal-dialog-body">{children}</div>
      <FormFeedback error={error} />
      <div className="modal-dialog-actions">
        <button
          type="button"
          className="btn btn-sec"
          disabled={isBusy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn"
          disabled={isBusy}
          onClick={() => void confirm()}
        >
          {isBusy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </ModalDialog>
  );
}
