import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { chooseOption } from '../../test/select';
import { Select, type SelectOption } from './Select';

const options: SelectOption[] = [
  { value: '', label: 'Select a scope', disabled: true },
  { value: 'all', label: 'All posts' },
  { value: 'topic', label: 'One topic' },
  { value: 'hashtag', label: 'One hashtag' },
];

function Harness({
  initial = 'all',
  onChange,
  disabled,
}: {
  initial?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form>
      <label>
        Scope
        <Select
          name="scope"
          value={value}
          options={options}
          disabled={disabled}
          onChange={(next) => {
            setValue(next);
            onChange?.(next);
          }}
        />
      </label>
      <p data-testid="outside">outside</p>
    </form>
  );
}

it('associates with a wrapping label and shows the selected label', () => {
  render(<Harness />);
  const control = screen.getByLabelText('Scope');
  expect(control).toHaveAttribute('role', 'combobox');
  expect(control).toHaveTextContent('All posts');
  expect(control).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(document.querySelector('input[name="scope"]')).toHaveValue('all');
});

it('works with an explicit id and label htmlFor', () => {
  render(
    <>
      <label htmlFor="metric">Metric</label>
      <Select
        id="metric"
        value="b"
        options={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta' },
        ]}
        onChange={() => {}}
      />
    </>,
  );
  expect(screen.getByLabelText('Metric')).toHaveTextContent('Beta');
  expect(screen.getByRole('combobox', { name: 'Metric' })).toHaveAttribute(
    'id',
    'metric',
  );
});

it('opens on click, selects an option, closes and returns focus', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  const control = screen.getByRole('combobox', { name: 'Scope' });
  await user.click(control);
  expect(control).toHaveAttribute('aria-expanded', 'true');
  const list = screen.getByRole('listbox');
  const items = screen.getAllByRole('option');
  expect(items.map((item) => item.textContent)).toEqual([
    'Select a scope',
    'All posts',
    'One topic',
    'One hashtag',
  ]);
  expect(screen.getByRole('option', { name: 'All posts' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    screen.getByRole('option', { name: 'Select a scope' }),
  ).toHaveAttribute('aria-disabled', 'true');
  await user.click(screen.getByRole('option', { name: 'One topic' }));
  expect(onChange).toHaveBeenCalledWith('topic');
  expect(list).not.toBeInTheDocument();
  expect(control).toHaveTextContent('One topic');
  expect(control).toHaveFocus();
  expect(document.querySelector('input[name="scope"]')).toHaveValue('topic');
});

it('ignores clicks on disabled options', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  await user.click(screen.getByRole('combobox', { name: 'Scope' }));
  await user.click(screen.getByRole('option', { name: 'Select a scope' }));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

it('supports the chooseOption test helper', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  await chooseOption(user, screen.getByLabelText('Scope'), 'One hashtag');
  expect(onChange).toHaveBeenCalledWith('hashtag');
  expect(screen.getByLabelText('Scope')).toHaveTextContent('One hashtag');
});

it('navigates with the keyboard', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  const control = screen.getByRole('combobox', { name: 'Scope' });
  control.focus();
  await user.keyboard('{ArrowDown}');
  expect(control).toHaveAttribute('aria-expanded', 'true');
  const active = () =>
    document.getElementById(control.getAttribute('aria-activedescendant')!);
  expect(active()).toHaveTextContent('All posts');
  await user.keyboard('{ArrowDown}');
  expect(active()).toHaveTextContent('One topic');
  await user.keyboard('{End}');
  expect(active()).toHaveTextContent('One hashtag');
  await user.keyboard('{Home}');
  // Home skips the disabled placeholder option.
  expect(active()).toHaveTextContent('All posts');
  await user.keyboard('{ArrowUp}');
  expect(active()).toHaveTextContent('All posts');
  await user.keyboard('o');
  expect(active()).toHaveTextContent('One topic');
  await user.keyboard('{Enter}');
  expect(onChange).toHaveBeenCalledWith('topic');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(control).toHaveFocus();
  await user.keyboard(' ');
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(onChange).toHaveBeenCalledTimes(1);
});

it('closes when clicking outside without changing the value', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);
  await user.click(screen.getByRole('combobox', { name: 'Scope' }));
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  await user.click(screen.getByTestId('outside'));
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(onChange).not.toHaveBeenCalled();
});

it('does not open while disabled', async () => {
  const user = userEvent.setup();
  render(<Harness disabled />);
  const control = screen.getByRole('combobox', { name: 'Scope' });
  expect(control).toBeDisabled();
  await user.click(control);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

it('shows the placeholder when no option matches the value', () => {
  render(
    <Select
      aria-label="Language"
      value=""
      placeholder="Pick a language"
      options={[{ value: 'en', label: 'English' }]}
      onChange={() => {}}
    />,
  );
  expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent(
    'Pick a language',
  );
});
