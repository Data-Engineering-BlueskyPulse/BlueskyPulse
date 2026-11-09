import { Link } from 'react-router';

// Pages that Overview links to without summarising; no counts are requested here.
export function OverviewMoreAnalysis({
  activeTopicId,
  activeTopicName,
  canReadWatchlist,
}: {
  activeTopicId: string | undefined;
  activeTopicName: string | null;
  canReadWatchlist: boolean;
}) {
  return (
    <section className="overview-links" aria-labelledby="overview-more">
      <h2 id="overview-more">More analysis</h2>
      <div className="grid2">
        <article className="card link-card">
          <h3>Activity hours</h3>
          <p className="sub">
            New posts by weekday and hour
            {activeTopicName ? ` for ${activeTopicName}` : ''}. This page uses
            its own observation window of at least 7 days.
          </p>
          <p className="pill prop">Not summarised on Overview</p>
          {activeTopicId && (
            <Link
              className="btn btn-sec"
              to={`/hours?${new URLSearchParams({ kind: 'topic', value: activeTopicId })}`}
            >
              Open Activity hours
            </Link>
          )}
        </article>
        {canReadWatchlist && (
          <article className="card link-card">
            <h3>Watchlist</h3>
            <p className="sub">
              New posts mentioning your watchlist keywords, counted from when
              each watchlist became active.
            </p>
            <p className="pill prop">Not summarised on Overview</p>
            <Link className="btn btn-sec" to="/watchlist">
              Open Watchlist
            </Link>
          </article>
        )}
      </div>
    </section>
  );
}
