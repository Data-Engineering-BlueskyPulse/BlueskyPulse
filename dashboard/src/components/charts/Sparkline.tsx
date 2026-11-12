// Decorative trend line; the exact values are always shown as text nearby.
// Null values break the line so missing coverage is never drawn as zero.
export function Sparkline({
  values,
  color,
  height = 40,
  area = false,
}: {
  values: (number | null)[];
  color: string;
  height?: number;
  /** Shade the region under the line and mark the latest value. */
  area?: boolean;
}) {
  const width = 200;
  const maximum = Math.max(1, ...values.map((value) => value ?? 0));
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const point = (index: number, value: number) => ({
    x: (index * step).toFixed(1),
    y: (height - 2 - (value / maximum) * (height - 4)).toFixed(1),
  });
  const segments: string[] = [];
  let current = '';
  values.forEach((value, index) => {
    if (value === null) {
      if (current) segments.push(current);
      current = '';
      return;
    }
    const { x, y } = point(index, value);
    current += `${current ? 'L' : 'M'}${x},${y}`;
  });
  if (current) segments.push(current);
  let lastIndex = values.length - 1;
  while (lastIndex >= 0 && values[lastIndex] === null) lastIndex -= 1;
  const last = lastIndex >= 0 ? point(lastIndex, values[lastIndex]!) : null;
  return (
    <svg
      className="sparkline block w-full"
      style={{ height }}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {area &&
        segments.map((path) => {
          const [, firstX] = /^M([\d.]+)/.exec(path)!;
          const [, lastX] = /([\d.]+),[\d.]+$/.exec(path)!;
          return (
            <path
              key={`area-${path}`}
              d={`${path}L${lastX},${height}L${firstX},${height}Z`}
              fill={color}
              opacity="0.12"
            />
          );
        })}
      {segments.map((path) => (
        <path
          key={path}
          d={path}
          fill="none"
          stroke={color}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {area && last && <circle cx={last.x} cy={last.y} r="2.8" fill={color} />}
    </svg>
  );
}
