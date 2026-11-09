import { useState, type ReactNode } from 'react';
import { ModalDialog } from './ModalDialog';
import { FormFeedback } from './FormFeedback';

// Confirms a consequential action; failures stay inside the dialog.
export function ConfirmDialog({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function confirm() {
    setIsBusy(true);
    setError(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(failure);
      setIsBusy(false);
    }
  }
  return (
    <ModalDialog title={title} onClose={onClose} closeLabel="Cancel">
      <div className="modal-dialog-body">{children}</div>
      <FormFeedback error={error} />
      <div className="modal-dialog-actions">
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
