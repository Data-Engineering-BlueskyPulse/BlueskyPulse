import { stateLabel } from '../lib/states';
import type { PipelineState } from '../types/pipeline.types';

export function StatePill({ state }: { state: PipelineState }) {
  return (
    <span className={`pipeline-pill pipeline-pill-${state}`}>
      <span className="status-dot" aria-hidden="true" />
      {stateLabel[state]}
    </span>
  );
}
