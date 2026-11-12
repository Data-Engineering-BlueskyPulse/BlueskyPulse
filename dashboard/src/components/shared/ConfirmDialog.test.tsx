import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
import { ToastProvider } from './ToastProvider';

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    },
  });
});

function show(onConfirm: () => Promise<void>, onClose = vi.fn()) {
  render(
    <ToastProvider>
      <ConfirmDialog
        title="Remove member"
        confirmLabel="Remove member"
        successMessage="user@example.com was removed from the workspace."
        onConfirm={onConfirm}
        onClose={onClose}
      >
        <p>user@example.com loses access.</p>
      </ConfirmDialog>
    </ToastProvider>,
  );
  return onClose;
}

it('places Cancel beside the confirm button and closes without confirming', async () => {
  const onConfirm = vi.fn(async () => {});
  const onClose = show(onConfirm);
  const actions = screen
    .getByRole('button', { name: 'Remove member' })
    .closest('.modal-dialog-actions') as HTMLElement;
  await userEvent.click(
    within(actions).getByRole('button', { name: 'Cancel' }),
  );
  expect(onClose).toHaveBeenCalledOnce();
  expect(onConfirm).not.toHaveBeenCalled();
  expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
});

it('announces success in a toast and closes', async () => {
  const onClose = show(async () => {});
  await userEvent.click(screen.getByRole('button', { name: 'Remove member' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'user@example.com was removed from the workspace.',
  );
  expect(onClose).toHaveBeenCalledOnce();
});

it('announces failure in a toast and keeps the dialog open', async () => {
  const onClose = show(async () => {
    throw new Error('A workspace must keep at least one Admin.');
  });
  await userEvent.click(screen.getByRole('button', { name: 'Remove member' }));
  const alerts = await screen.findAllByRole('alert');
  expect(alerts).toHaveLength(2);
  expect(
    alerts.find((alert) => alert.classList.contains('toast')),
  ).toHaveTextContent('at least one Admin');
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Dismiss notification' }),
  );
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});
