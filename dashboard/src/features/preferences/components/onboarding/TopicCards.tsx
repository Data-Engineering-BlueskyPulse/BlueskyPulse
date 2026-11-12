import { useId, useState, type CSSProperties } from 'react';
import { seriesColors } from '../../../../components/charts/series-colors';
import { availableTopicIds } from '../../lib/topic-selection';
import type { TopicLabel } from '../../../topics/types/topic-activity.types';

const maximumTopics = 5;

// Topic names only: the catalogue has no volumes, terms or groups to preview.
export function TopicCards({
  labels,
  selected,
  onChange,
}: {
  labels: TopicLabel[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const chosen = availableTopicIds(selected, labels);
  const isFull = chosen.length >= maximumTopics;
  const needle = query.trim().toLowerCase();
  const visible = labels.filter((label) =>
    label.name.toLowerCase().includes(needle),
  );
  const nameOf = (id: string) =>
    labels.find((label) => label.id === id)?.name ?? id;
  const toggle = (id: string) =>
    onChange(
      chosen.includes(id)
        ? chosen.filter((item) => item !== id)
        : [...chosen, id],
    );

  return (
    <>
      <div className="tray" aria-live="polite">
        <b className="num">
          Selected {chosen.length}/{maximumTopics}
        </b>
        {chosen.length ? (
          chosen.map((id, index) => (
            <span className="tchip" key={id}>
              <i className="dot" style={{ background: seriesColors[index] }} />
              {index + 1}. {nameOf(id)}
              <button
                type="button"
                aria-label={`Remove ${nameOf(id)}`}
                onClick={() => toggle(id)}
              >
                ×
              </button>
            </span>
          ))
        ) : (
          <span className="muted">
            No topics selected. Overview will use the dashboard defaults.
          </span>
        )}
      </div>
      {selected.length !== chosen.length && (
        <p className="note">
          Some saved topics are no longer in the catalogue and will not be
          saved.
        </p>
      )}
      {isFull && (
        <p className="callout">
          You have chosen 5 topics. Remove one to choose another; comparison
          charts show at most 5 lines so they stay readable.
        </p>
      )}
      {chosen.length >= 2 && (
        <p className="note">
          A post can match several topics, so topic counts are never added
          together.
        </p>
      )}
      <div className="topic-search max-w-[420px]">
        <label className="lbl" htmlFor={searchId}>
          Search topics
        </label>
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="For example: technology…"
          autoComplete="off"
        />
      </div>
      {visible.length ? (
        <div className="tgrid grid grid-cols-[repeat(auto-fill,_minmax(min(230px,_100%),_1fr))] gap-[12px]">
          {visible.map((label) => {
            const slot = chosen.indexOf(label.id);
            const isSelected = slot >= 0;
            return (
              <button
                key={label.id}
                type="button"
                className="tcard"
                aria-pressed={isSelected}
                disabled={isFull && !isSelected}
                style={
                  isSelected
                    ? ({ '--slot': seriesColors[slot] } as CSSProperties)
                    : undefined
                }
                onClick={() => toggle(label.id)}
              >
                <span className="nm">
                  <span>{label.name}</span>
                  {isSelected && (
                    <span className="slotno" aria-hidden="true">
                      {slot + 1}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <b>
            {labels.length
              ? `No topics match “${query.trim()}”.`
              : 'No topics are available in the shared catalogue.'}
          </b>
          <span>
            Topics come from the shared analytics catalogue. Setup cannot add
            new ones.
          </span>
        </div>
      )}
    </>
  );
}
