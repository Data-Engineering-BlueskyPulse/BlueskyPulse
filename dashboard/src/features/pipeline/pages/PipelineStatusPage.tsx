import { FormFeedback } from '../../../components/shared/FormFeedback';
import { browserTimezone, displayTime } from '../../../lib/display-time';
import { usePipelineStatus } from '../hooks/pipeline-context';
import { ago } from '../lib/format';
import { buildStageDetailLines } from '../lib/stage-details';
import { CollectorJobsPanel } from '../components/CollectorJobsPanel';
import { StatePill } from '../components/StatePill';
import type { PipelineComponent } from '../types/pipeline.types';

const names: Record<PipelineComponent['id'], string> = {
  collector: 'Collector',
  'processing-source': 'Processing · posts',
  'processing-sink': 'Processing · interactions',
  data: 'Stored data',
};

export function PipelineStatusPage({ permissions }: { permissions: string[] }) {
  const { status, error, refresh } = usePipelineStatus();
  const canManageJobs = permissions.includes('workspace.update');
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
            Bootstrap or restart with{' '}
            <code>./infra/run-pipeline-flow.sh</code> from the repository root. After
            resetting Kafka volumes, also clear{' '}
            <code>processing/data/checkpoints/processing-live</code> and{' '}
            <code>interaction-sink</code> before starting streams. Stopped stages show
            the last error and hints below.
          </p>
        </section>
      )}
      <CollectorJobsPanel canManage={canManageJobs} />
    </>
  );
}

function Details({ part }: { part: PipelineComponent }) {
  const lines = buildStageDetailLines(part);
  return (
    <ul className="pipeline-details">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
