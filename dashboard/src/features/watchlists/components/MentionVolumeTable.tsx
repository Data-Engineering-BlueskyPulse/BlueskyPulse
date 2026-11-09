import { displayTime } from '../../../lib/display-time';
import { useState } from 'react';
import {
  mentionStatus,
  type MentionSeries,
  type MentionBucket,
} from '../types/watchlist-analytics.types';

export function MentionVolumeTable({
  series,
  timezone,
  canReadEvidence,
  onSelect,
}: {
  series: MentionSeries;
  timezone: string;
  canReadEvidence: boolean;
  onSelect: (bucket: MentionBucket) => void;
}) {
  const [page, setPage] = useState(0);
  const rows = series.buckets.slice(page * 24, (page + 1) * 24);
  return (
    <>
      <div className="post-volume-table overflow-x-auto">
        <table>
          <caption>
            New mentions by UTC bucket · {series.watchlist.name}
          </caption>
          <thead>
            <tr>
              <th>From → to (UTC)</th>
              <th>Display time ({timezone})</th>
              <th>New mentions</th>
              <th>Coverage</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((bucket) => (
              <tr key={bucket.from}>
                <td>
                  {bucket.from} → {bucket.to}
                </td>
                <td>
                  {displayTime(bucket.from, timezone)} →{' '}
                  {displayTime(bucket.to, timezone)}
                </td>
                <td>{bucket.count ?? '—'}</td>
                <td>{mentionStatus(bucket.status)}</td>
                <td>
                  {canReadEvidence && bucket.count !== null ? (
                    <button
                      type="button"
                      className="button"
                      onClick={() => onSelect(bucket)}
                    >
                      View matching posts
                    </button>
                  ) : (
                    'Unavailable'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-pagination">
        <button
          className="button"
          disabled={page === 0}
          onClick={() => setPage((value) => value - 1)}
        >
          Previous page
        </button>
        <span>
          {page + 1}/{Math.max(1, Math.ceil(series.buckets.length / 24))}
        </span>
        <button
          className="button"
          disabled={(page + 1) * 24 >= series.buckets.length}
          onClick={() => setPage((value) => value + 1)}
        >
          Next page
        </button>
      </div>
    </>
  );
}
