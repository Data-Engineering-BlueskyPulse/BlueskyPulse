import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { ApiError } from '../../../lib/http';
import { displayTime } from '../../../lib/display-time';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import type {
  OverviewContext,
  OverviewSource,
  PanelState,
} from '../types/overview.types';

export function OverviewPanel({
  title,
  subtitle,
  state,
  source,
  context,
  retry,
  detailsTo,
  foot,
  children,
}: {
  title: string;
  subtitle?: string;
  state: PanelState<unknown>;
  source: OverviewSource<unknown> | null;
  context: OverviewContext | null;
  retry: () => void;
  detailsTo?: string;
  foot?: string;
  children: ReactNode;
}) {
  const id = `overview-${title.toLowerCase().replaceAll(' ', '-')}`;
  const coverage =
    state.status === 'ready' ? state.response.meta.coverage.status : null;
  return (
    <section
      className="card overview-panel min-w-0 wrap-anywhere"
      aria-labelledby={id}
    >
      <header className="card-h flex justify-between gap-[12px] items-start flex-wrap">
        <div>
          <h2 id={id}>{title}</h2>
          {subtitle && <p className="sub">{subtitle}</p>}
        </div>
        {detailsTo && (
          <Link className="btn-ghost sm" to={detailsTo}>
            View details<span className="sr-only"> for {title}</span>
          </Link>
        )}
      </header>
      <div className="pills flex gap-[6px] flex-wrap">
        {source && (
          <span className="pill">
            {source.meta.source_mode === 'fixture'
              ? 'Demo source'
              : 'Live source'}
            : <span>{source.meta.fixture_id ?? 'Connected source'}</span>
          </span>
        )}
        {context && (
          <span
            className="pill"
            title={`[${context.from}, ${context.to}) UTC, end exclusive`}
          >
            {displayTime(context.from, context.timezone)} –{' '}
            {displayTime(context.to, context.timezone)}
          </span>
        )}
        {coverage && (
          <span className={coverage === 'complete' ? 'pill' : 'pill warn'}>
            Coverage: {coverage}
          </span>
        )}
      </div>
      {state.status === 'error' ? (
        <div className="panel-state flex flex-col gap-[10px] items-start">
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
          <button className="btn btn-sec" onClick={retry}>
            Retry {title}
          </button>
          <p className="note">
            This panel is paused after an error. Retry uses the current applied
            window.
          </p>
        </div>
      ) : state.status === 'unavailable' ||
        state.status === 'unsupportedSelection' ? (
        <div className="empty">
          <p role="status">
            {state.reason === 'SOURCE_NOT_CONNECTED'
              ? 'This analytics source is not connected.'
              : state.reason}
          </p>
          {state.status === 'unavailable' && (
            <button className="btn btn-sec" onClick={retry}>
              Retry {title}
            </button>
          )}
        </div>
      ) : state.status === 'waitingForContext' ? (
        <p role="status" className="muted">
          Waiting for valid viewing defaults or filters.
        </p>
      ) : state.status !== 'ready' ? (
        <p role="status" className="muted">
          Loading {title}…
        </p>
      ) : (
        <>
          {children}
          <p className="foot">
            {foot && <>{foot} </>}
            Calculated at{' '}
            {context
              ? displayTime(
                  state.response.meta.last_updated_at,
                  context.timezone,
                )
              : state.response.meta.last_updated_at}
            ; this is not a collection freshness guarantee.
          </p>
        </>
      )}
    </section>
  );
}
