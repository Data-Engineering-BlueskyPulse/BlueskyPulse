const countFormat = new Intl.NumberFormat('en-US');

// Null means not observed, so it is shown as unavailable rather than zero.
export function formatCount(value: number | null) {
  return value === null ? 'Unavailable' : countFormat.format(value);
}
