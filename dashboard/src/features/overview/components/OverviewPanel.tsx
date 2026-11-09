import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { ApiError } from '../../../lib/http';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import type {
  OverviewContext,
  OverviewSource,
  PanelState,
} from '../types/overview.types';
export function OverviewPanel({
  title,
  state,
  source,
  context,
  retry,
  children,
}: {
  title: string;
  state: PanelState<unknown>;
  source: OverviewSource<unknown> | null;
  context: OverviewContext | null;
  retry: () => void;
  children: ReactNode;
}) {
  const id = `overview-${title.toLowerCase().replaceAll(' ', '-')}`;
  return (
    <section className="analytics-panel overview-panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {source && (
        <p className="empty-note">
          {source.meta.source_mode === 'fixture'
            ? 'Demo source'
            : 'Live source'}
          : <span>{source.meta.fixture_id ?? 'Connected source'}</span>
        </p>
      )}
      {context && (
        <p>
          Applied {title === 'Topic activity' ? 'topics' : 'topic'}:{' '}
          {title === 'Topic activity'
            ? context.topics.join(', ')
            : context.activeTopic}
          .
        </p>
      )}
      {context && (
        <p className="empty-note">
          [{context.from}, {context.to}) UTC. {context.timezone}.
        </p>
      )}
      {state.status === 'error' ? (
        <>
          <FormFeedback
            error={
              state.error instanceof ApiError
                ? new Error(state.error.message)
                : state.error
            }
          />
          {state.error instanceof ApiError &&
            Object.entries(state.error.fields).map(([field, message]) => (
              <p key={field}>
                {message}
                {field === 'langs' && (
                  <Link to="/preferences">Update viewing preferences</Link>
                )}
              </p>
            ))}
          <button className="button" onClick={retry}>
            Retry {title}
          </button>
          <p className="empty-note">
            This panel is paused after an error. Retry uses the current applied
            window.
          </p>
        </>
      ) : state.status === 'unavailable' ||
        state.status === 'unsupportedSelection' ? (
        <>
          <p role="status">
            {state.reason === 'SOURCE_NOT_CONNECTED'
              ? 'This analytics source is not connected.'
              : state.reason}
          </p>
          {state.status === 'unavailable' && (
            <button className="button" onClick={retry}>
              Retry {title}
            </button>
          )}
        </>
      ) : state.status === 'waitingForContext' ? (
        <p role="status">Waiting for valid viewing defaults or filters.</p>
      ) : state.status !== 'ready' ? (
        <p role="status">Loading {title}…</p>
      ) : (
        <>
          <p className="empty-note">
            Coverage: {state.response.meta.coverage.status}. Calculated at{' '}
            {state.response.meta.last_updated_at}; this is not a collection
            freshness guarantee.
          </p>
          {children}
        </>
      )}
    </section>
  );
}
