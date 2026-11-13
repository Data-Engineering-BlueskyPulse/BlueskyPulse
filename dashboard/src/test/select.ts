import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

// Picks an option in the shared Select: opens the trigger, then clicks the option by its label.
// Accepts both the default `userEvent` export and a `userEvent.setup()` instance.
export async function chooseOption(
  user: Pick<UserEvent, 'click'>,
  control: HTMLElement,
  optionLabel: string | RegExp,
) {
  await user.click(control);
  const listId = control.getAttribute('aria-controls');
  const list = listId ? document.getElementById(listId) : null;
  const scope = list ? within(list) : screen;
  const option = await waitFor(() =>
    scope.getByRole('option', { name: optionLabel }),
  );
  await user.click(option);
}
