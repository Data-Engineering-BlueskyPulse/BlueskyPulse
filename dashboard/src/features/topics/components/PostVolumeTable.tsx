import { useState } from 'react';
import type {
  PostVolumeSeries,
  PostVolumeBucket,
} from '../types/topic-activity.types';
import { statusText } from '../types/topic-activity.types';
export function PostVolumeTable({
  series,
  canEvidence,
  open,
}: {
  series: PostVolumeSeries[];
  canEvidence: boolean;
  open: (id: string, b: PostVolumeBucket) => void;
}) {
  const [page, setPage] = useState(0);
  const rows = series.flatMap((s) => s.buckets.map((b) => ({ s, b })));
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  return (
    <>
      <div className="post-volume-table">
        <table>
          <caption>New posts by label and UTC bucket</caption>
          <thead>
            <tr>
              <th>Label</th>
              <th>From → to (UTC)</th>
              <th>New posts</th>
              <th>Status</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(page * 50, (page + 1) * 50).map(({ s, b }) => (
              <tr key={s.label_id + b.from}>
                <td>{s.name}</td>
                <td>
                  {b.from}
                  <br />
                  {b.to}
                </td>
                <td>{b.count ?? '—'}</td>
                <td>{statusText(b.status)}</td>
                <td>
                  {canEvidence && (
                    <button
                      className="button"
                      onClick={() => open(s.label_id, b)}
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
          onClick={() => setPage((v) => v - 1)}
        >
          Previous page
        </button>
        <span>
          {page + 1}/{pages}
        </span>
        <button
          className="button"
          disabled={page + 1 >= pages}
          onClick={() => setPage((v) => v + 1)}
        >
          Next page
        </button>
      </div>
    </>
  );
}
