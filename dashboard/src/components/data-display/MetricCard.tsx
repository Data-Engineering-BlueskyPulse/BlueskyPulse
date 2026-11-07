export function MetricCard({
  label,
  value,
  unit,
  detail,
}: {
  label: string;
  value: number | string | null;
  unit: string;
  detail: string;
}) {
  return (
    <section className="metric-card">
      <h3>{label}</h3>
      <strong>{value ?? '—'}</strong>
      <span>{unit}</span>
      <small>{detail}</small>
    </section>
  );
}
