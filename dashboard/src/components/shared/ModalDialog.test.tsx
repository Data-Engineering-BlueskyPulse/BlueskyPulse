import { StrictMode, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { ModalDialog } from './ModalDialog';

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

it('supports a feature layout while preserving an accessible title and close label', () => {
  render(
    <ModalDialog
      title="Analytics details"
      className="analytics-details"
      closeLabel="Close details"
      onClose={vi.fn()}
    >
      <p>Snapshot</p>
    </ModalDialog>,
  );
  expect(screen.getByRole('dialog', { name: 'Analytics details' })).toHaveClass(
    'analytics-details',
  );
  expect(screen.getByRole('button', { name: 'Close details' })).toHaveFocus();
});

it('closes on native cancel and returns focus to its opener under StrictMode', async () => {
  function Journey() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open details</button>
        {open && (
          <ModalDialog title="Details" onClose={() => setOpen(false)}>
            Snapshot
          </ModalDialog>
        )}
      </>
    );
  }
  render(
    <StrictMode>
      <Journey />
    </StrictMode>,
  );
  const opener = screen.getByRole('button', { name: 'Open details' });
  await userEvent.click(opener);
  const dialog = screen.getByRole('dialog', { name: 'Details' });
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});
