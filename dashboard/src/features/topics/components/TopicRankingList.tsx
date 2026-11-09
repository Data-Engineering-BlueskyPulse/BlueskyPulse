import type { TopicRanking } from '../types/topic-activity.types';
import { statusText } from '../types/topic-activity.types';
export function TopicRankingList({
  items,
  choose,
}: {
  items: TopicRanking[];
  choose: (id: string) => void;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <section className="analytics-panel">
      <h2>Labels with the most new posts</h2>
      <p>Ranked by label within the same time window.</p>
      {items.length ? (
        items.map((i) => (
          <button
            className="topic-ranking-row"
            key={i.label_id}
            onClick={() => choose(i.label_id)}
          >
            <span>{i.name}</span>
            <span
              className="ranking-bar bg-accent h-[14px] rounded-[2px]"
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
