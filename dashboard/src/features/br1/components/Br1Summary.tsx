import { statusText, type Series } from '../types/br1.types';
export function Br1Summary({ series }: { series: Series[] }) {
  return (
    <div className="br1-summary">
      {series.map((s) => (
        <section key={s.label_id}>
          <h3>{s.name}</h3>
          <strong>{s.total ?? '—'}</strong>
          <span>new posts</span>
          <small>{statusText(s.status)}</small>
        </section>
      ))}
    </div>
  );
}
