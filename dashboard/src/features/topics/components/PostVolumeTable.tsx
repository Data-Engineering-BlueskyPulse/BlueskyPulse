import { displayTime } from '../../../lib/display-time';
import { useState } from 'react';
import type {
  PostVolumeSeries,
  PostVolumeBucket,
} from '../types/topic-activity.types';
import { statusText } from '../types/topic-activity.types';
export function PostVolumeTable({
  series,
  timezone,
  canReadEvidence,
  onSelect,
}: {
  series: PostVolumeSeries[];
  timezone: string;
  canReadEvidence: boolean;
  onSelect: (labelId: string, bucket: PostVolumeBucket) => void;
}) {
  const [page, setPage] = useState(0);
  const rows = series.flatMap((label) =>
    label.buckets.map((bucket) => ({ label, bucket })),
  );
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  return (
    <>
      <div className="post-volume-table overflow-x-auto">
        <table>
          <caption>New posts by label and UTC bucket</caption>
          <thead>
            <tr>
              <th>Label</th>
              <th>From → to (UTC)</th>
              <th>Display time ({timezone})</th>
              <th>New posts</th>
              <th>Status</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * 50, (page + 1) * 50).map(({ label, bucket }) => (
              <tr key={`${label.label_id}:${bucket.from}`}>
                <td>{label.name}</td>
                <td>
                  {bucket.from}
                  <br />
                  {bucket.to}
                </td>
                <td>
                  {displayTime(bucket.from, timezone)} →{' '}
                  {displayTime(bucket.to, timezone)}
                </td>
                <td>{bucket.count ?? '—'}</td>
                <td>{statusText(bucket.status)}</td>
                <td>
                  {canReadEvidence && (
                    <button
                      className="button"
                      onClick={() => onSelect(label.label_id, bucket)}
                    >
                      View posts
                    </button>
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
          onClick={() => setPage((currentPage) => currentPage - 1)}
        >
          Previous page
        </button>
        <span>
          {page + 1}/{pages}
        </span>
        <button
          className="button"
          disabled={page + 1 >= pages}
          onClick={() => setPage((currentPage) => currentPage + 1)}
        >
          Next page
        </button>
      </div>
    </>
  );
}
