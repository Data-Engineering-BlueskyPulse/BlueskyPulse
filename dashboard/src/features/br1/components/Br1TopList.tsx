import type { Rank } from '../types/br1.types';
import { statusText } from '../types/br1.types';
export function Br1TopList({
  items,
  choose,
}: {
  items: Rank[];
  choose: (id: string) => void;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <section className="br1-panel">
      <h2>Labels with the most new posts</h2>
      <p>Ranked by label within the same time window.</p>
      {items.length ? (
        items.map((i) => (
          <button
            className="br1-rank"
            key={i.label_id}
            onClick={() => choose(i.label_id)}
          >
            <span>{i.name}</span>
            <span
              className="br1-bar"
              aria-hidden="true"
              style={{ width: `${(i.count * 55) / max}%` }}
            />
            <strong>{i.count}</strong>
            <small>{statusText(i.status)}</small>
          </button>
        ))
      ) : (
        <p>No tracked labels in this time window.</p>
      )}
    </section>
  );
}
