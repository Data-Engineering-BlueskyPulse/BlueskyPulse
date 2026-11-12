import { Link } from 'react-router';
import { usePipelineStatus } from '../hooks/pipeline-context';
import { isBad } from '../lib/states';

export function PipelineBanner() {
  const { status } = usePipelineStatus();
  if (!status || !isBad(status.overall)) return null;
  const worst = status.components.find(
    (part) => part.status === status.overall,
  );
  return (
    <p
      className={`notice pipeline-banner pipeline-banner-${status.overall}`}
      role="status"
    >
      {status.overall === 'stopped'
        ? 'The data pipeline has stopped, so new data is not arriving.'
        : 'The data pipeline is delayed, so the newest data may be missing.'}
      {worst && ` ${worst.message}`}{' '}
      <Link to="/status">View pipeline status</Link>
    </p>
  );
}
