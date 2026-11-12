import { Link } from 'react-router';
import { usePipelineStatus } from '../hooks/pipeline-context';
import { clock } from '../lib/format';
import { stateLabel } from '../lib/states';

export function PipelineStatusPill() {
  const { status } = usePipelineStatus();
  if (!status) return null;
  return (
    <Link
      to="/status"
      className={`pipeline-pill pipeline-pill-${status.overall}`}
      title="Open pipeline status"
    >
      <span className="status-dot" aria-hidden="true" />
      <span>Pipeline {stateLabel[status.overall].toLowerCase()}</span>
      {status.data_through && (
        <span className="pipeline-pill-data">
          Data through {clock(status.data_through)}
        </span>
      )}
    </Link>
  );
}
