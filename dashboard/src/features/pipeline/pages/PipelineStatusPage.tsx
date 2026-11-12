import { FormFeedback } from '../../../components/shared/FormFeedback';
import { browserTimezone, displayTime } from '../../../lib/display-time';
import { usePipelineStatus } from '../hooks/pipeline-context';
import { ago } from '../lib/format';
import { StatePill } from '../components/StatePill';
import type { PipelineComponent } from '../types/pipeline.types';

const names: Record<PipelineComponent['id'], string> = {
  collector: 'Collector',
  'processing-source': 'Processing · posts',
  'processing-sink': 'Processing · interactions',
  data: 'Stored data',
};

export function PipelineStatusPage() {
  const { status, error, refresh } = usePipelineStatus();
  return (
    <>
      <header className="page-heading">
        <div className="page-title flex items-center gap-[12px]">
          <h1>Pipeline status</h1>
          {status && <StatePill state={status.overall} />}
        </div>
        <p>
          Whether new posts are still being collected, processed and stored.
          Checked every 30 seconds while this tab is open.
        </p>
      </header>
      {error !== undefined && (
        <div className="panel-state flex flex-col gap-[10px] items-start">
          <FormFeedback error={error} />
          <button type="button" className="btn btn-sec" onClick={refresh}>
            Retry
          </button>
        </div>
      )}
      {!status && error === undefined && (
        <p role="status" className="muted">
          Loading pipeline status…
        </p>
      )}
      {status && (
        <section
          className="card catalogue-section"
          aria-label="Pipeline stages"
        >
          <div
            className="tbl-wrap catalogue-table"
            tabIndex={0}
            role="region"
            aria-label="Pipeline stages table scroll area"
          >
            <table aria-label="Pipeline stages">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {status.components.map((part) => (
                  <tr key={part.id}>
                    <th scope="row">{names[part.id]}</th>
                    <td>
                      <StatePill state={part.status} />
                    </td>
                    <td className="catalogue-changed">
                      {part.last_seen_at
                        ? `${ago(part.last_seen_at)} (${displayTime(part.last_seen_at, browserTimezone())})`
                        : '—'}
                    </td>
                    <td>
                      <Details part={part} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted pipeline-note">
            Start or restart the pipeline from the repository root with{' '}
            <code>
              docker compose --env-file .env -f infra/docker-compose.yml
              --profile pipeline up -d
            </code>
            . A stopped stage keeps its last error here until it starts again.
          </p>
        </section>
      )}
    </>
  );
}

function Details({ part }: { part: PipelineComponent }) {
  const { details } = part;
  const lines: string[] = [part.message];
  if (typeof details.last_batch_id === 'number')
    lines.push(
      `Last batch ${details.last_batch_id}${typeof details.last_batch_rows === 'number' ? ` (${details.last_batch_rows} rows)` : ''}${typeof details.last_batch_at === 'string' ? `, ${ago(details.last_batch_at)}` : ''}.`,
    );
  if (
    typeof details.dropped_since_start === 'number' &&
    details.dropped_since_start > 0
  )
    lines.push(`${details.dropped_since_start} records dropped since start.`);
  if (typeof details.last_error === 'string')
    lines.push(`Last error: ${details.last_error}`);
  return (
    <ul className="pipeline-details">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
