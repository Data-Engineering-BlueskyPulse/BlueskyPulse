import type {
  PipelineComponent,
  PipelineState,
  PipelineStatus,
} from './types/pipeline.types';

export function component(
  id: PipelineComponent['id'],
  status: PipelineState = 'healthy',
  patch: Partial<PipelineComponent> = {},
): PipelineComponent {
  return {
    id,
    status,
    last_seen_at: '2026-11-11T11:59:50Z',
    reason: null,
    message: 'Fine.',
    details: {},
    ...patch,
  };
}

export function pipelineStatus(
  overall: PipelineState = 'healthy',
  patch: Partial<PipelineStatus> = {},
): PipelineStatus {
  return {
    overall,
    checked_at: '2026-11-11T12:00:00Z',
    data_through: '2026-11-11T11:58:00Z',
    components: [
      component('collector'),
      component('processing-source'),
      component('processing-sink'),
      component('data'),
    ],
    ...patch,
  };
}
