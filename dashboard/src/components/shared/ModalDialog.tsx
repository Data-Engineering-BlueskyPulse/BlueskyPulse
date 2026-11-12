import { useEffect, useId, useRef, type ReactNode } from 'react';

export function ModalDialog({
  title,
  onClose,
  children,
  closeLabel = 'Close',
  hasHeaderClose = true,
  className = 'modal-dialog',
  headerClassName = 'modal-dialog-header',
  closeButtonClassName = 'btn-ghost sm',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel?: string;
  // False when the dialog body supplies its own dismiss button.
  hasHeaderClose?: boolean;
  className?: string;
  headerClassName?: string;
  closeButtonClassName?: string;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current!;
    element.showModal();
    closeButton.current?.focus();
    return () => {
      element.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className={headerClassName}>
        <h2 id={titleId}>{title}</h2>
        {hasHeaderClose && (
          <button
            ref={closeButton}
            type="button"
            className={closeButtonClassName}
            onClick={onClose}
          >
            {closeLabel}
          </button>
        )}
      </header>
      {children}
    </dialog>
  );
}
