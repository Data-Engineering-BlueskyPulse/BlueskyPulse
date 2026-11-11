import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ChipInput } from './ChipInput';

function Harness({ onSubmit }: { onSubmit: () => void }) {
  const [values, setValues] = useState(['spark']);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <ChipInput
        label="Keywords"
        values={values}
        onChange={setValues}
        prefix="#"
      />
      <output>{values.join('|')}</output>
    </form>
  );
}

it('adds entries on Enter, comma and blur without submitting the form', async () => {
  const onSubmit = vi.fn();
  render(<Harness onSubmit={onSubmit} />);
  const input = screen.getByLabelText('Keywords');
  await userEvent.type(input, 'data engineering{Enter}');
  await userEvent.type(input, 'ai,');
  await userEvent.type(input, 'spark{Enter}');
  await userEvent.type(input, ' kafka ');
  await userEvent.tab();
  expect(screen.getByRole('status')).toHaveTextContent(
    'spark|data engineering|ai|kafka',
  );
  expect(onSubmit).not.toHaveBeenCalled();
});

it('removes a chip by its button or by Backspace in the empty field', async () => {
  render(<Harness onSubmit={vi.fn()} />);
  const input = screen.getByLabelText('Keywords');
  await userEvent.type(input, 'ai{Enter}kafka{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Remove #ai' }));
  expect(screen.getByRole('status')).toHaveTextContent('spark|kafka');
  await userEvent.type(input, '{Backspace}');
  expect(screen.getByRole('status')).toHaveTextContent('spark');
});
