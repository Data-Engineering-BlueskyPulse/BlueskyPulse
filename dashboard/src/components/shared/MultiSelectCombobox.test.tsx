import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import {
  MultiSelectCombobox,
  type ComboboxOption,
} from './MultiSelectCombobox';

const options: ComboboxOption[] = [
  { id: 'a', label: 'ada@example.com', detail: 'Ada Lovelace' },
  {
    id: 'b',
    label: 'bob@example.com',
    detail: 'Bob Stone',
    hint: 'Currently: User',
  },
  { id: 'c', label: 'cy@example.com', detail: 'Cy Young' },
];

function Harness({ initial = [] as string[] }) {
  const [ids, setIds] = useState(initial);
  return (
    <>
      <MultiSelectCombobox
        label="Assigned users"
        options={options}
        selectedIds={ids}
        onChange={setIds}
      />
      <output aria-label="selected">{ids.join(',')}</output>
    </>
  );
}

it('filters by label or detail, selects with the keyboard and shows removable chips', async () => {
  render(<Harness />);
  const box = screen.getByRole('combobox', { name: 'Assigned users' });
  await userEvent.click(box);
  expect(screen.getAllByRole('option')).toHaveLength(3);
  expect(screen.getByText('Currently: User')).toBeVisible();

  await userEvent.type(box, 'stone');
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await userEvent.keyboard('{Enter}');
  expect(screen.getByLabelText('selected')).toHaveTextContent('b');
  expect(
    screen.getByRole('button', { name: 'Remove bob@example.com' }),
  ).toBeVisible();

  // Both remaining addresses contain "example"; the arrow moves to the second one.
  await userEvent.type(box, 'example');
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(screen.getByLabelText('selected')).toHaveTextContent('b,c');
});

it('hides chosen people from the list, removes chips and backspaces the last one', async () => {
  render(<Harness initial={['a', 'c']} />);
  const box = screen.getByRole('combobox', { name: 'Assigned users' });
  await userEvent.click(box);
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await userEvent.click(
    screen.getByRole('button', { name: 'Remove ada@example.com' }),
  );
  expect(screen.getByLabelText('selected')).toHaveTextContent('c');
  await userEvent.click(box);
  await userEvent.keyboard('{Backspace}');
  expect(screen.getByLabelText('selected')).toHaveTextContent('');
});

it('closes on Escape and says so when nothing matches', async () => {
  render(<Harness />);
  const box = screen.getByRole('combobox', { name: 'Assigned users' });
  await userEvent.click(box);
  await userEvent.type(box, 'zzz');
  expect(screen.getByText('No matches.')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(box).toHaveAttribute('aria-expanded', 'false');
});
