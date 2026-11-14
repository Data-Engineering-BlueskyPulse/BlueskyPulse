import { request } from '../../../lib/http';
import type {
  CollectorJobSummary,
  CollectorJobsResponse,
  CreateRealtimeJobRequest,
} from '../types/collector-job.types';

export function listCollectorJobs(signal?: AbortSignal) {
  return request<CollectorJobsResponse>(
    '/collector/jobs',
    'GET',
    undefined,
    signal,
  ).then((body) => body.jobs);
}

export function createRealtimeJob(body: CreateRealtimeJobRequest) {
  return request<{ id: number; job_type: string }>(
    '/collector/jobs/realtime',
    'POST',
    body,
  );
}

export function pauseCollectorJob(id: number) {
  return request<void>(`/collector/jobs/${id}/pause`, 'POST');
}

export function resumeCollectorJob(id: number) {
  return request<void>(`/collector/jobs/${id}/resume`, 'POST');
}

export function cancelCollectorJob(id: number) {
  return request<void>(`/collector/jobs/${id}/cancel`, 'POST');
}

export function retryCollectorJob(id: number) {
  return request<void>(`/collector/jobs/${id}/retry`, 'POST');
}

export type { CollectorJobSummary };
