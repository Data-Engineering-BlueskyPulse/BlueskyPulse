import type { PipelineState } from '../types/pipeline.types';

const order: PipelineState[] = [
  'healthy',
  'paused',
  'unknown',
  'delayed',
  'stopped',
];

export const rank = (state: PipelineState) => order.indexOf(state);
export const isBad = (state: PipelineState) =>
  state === 'delayed' || state === 'stopped';

export const stateLabel: Record<PipelineState, string> = {
  healthy: 'Healthy',
  paused: 'Paused',
  unknown: 'Unknown',
  delayed: 'Delayed',
  stopped: 'Stopped',
};
