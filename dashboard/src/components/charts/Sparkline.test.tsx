import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Sparkline } from './Sparkline';

it('breaks the line at missing values instead of drawing zero', () => {
  const { container } = render(
    <Sparkline values={[1, 2, null, 0, 4]} color="#fff" />,
  );
  const paths = container.querySelectorAll('path');
  expect(paths).toHaveLength(2);
  expect(paths[0].getAttribute('d')?.match(/[ML]/g)).toHaveLength(2);
  expect(paths[1].getAttribute('d')?.match(/[ML]/g)).toHaveLength(2);
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
});

it('draws a shaded area and marks the latest value when area is set', () => {
  const { container } = render(
    <Sparkline values={[1, null, 3, 2]} color="#fff" area />,
  );
  expect(container.querySelectorAll('path')).toHaveLength(4);
  expect(container.querySelector('circle')).toBeInTheDocument();
  expect(container.querySelector('svg')).toHaveStyle({ height: '40px' });
});
