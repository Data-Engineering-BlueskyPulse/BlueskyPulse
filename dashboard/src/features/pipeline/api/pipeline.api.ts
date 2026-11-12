import { ApiError, request } from '../../../lib/http';
import { stateLabel } from '../lib/states';
import type { PipelineStatus } from '../types/pipeline.types';

export async function getPipelineStatus(signal?: AbortSignal) {
  const body = await request<PipelineStatus>(
    '/pipeline/status',
    'GET',
    undefined,
    signal,
  );
  if (!body || !(body.overall in stateLabel) || !Array.isArray(body.components))
    throw new ApiError(0, 'INVALID_RESPONSE', 'Invalid pipeline status.');
  return body;
}
