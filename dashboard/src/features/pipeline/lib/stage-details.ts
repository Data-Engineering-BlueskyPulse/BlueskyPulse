import { ago } from './format';
import type { PipelineComponent } from '../types/pipeline.types';

const REASON_HINTS: Record<string, string> = {
  DROPPING_DATA:
    'Some records were dropped during enrichment (often AppView could not load target posts). The stream may still be running.',
  NO_RECENT_BATCH:
    'No completed micro-batch recently. Long-running enrichment can delay the next batch report.',
  FAILED:
    'The Spark stream stopped. After resetting Kafka, delete processing checkpoints and restart stream and sink.',
  HEARTBEAT_LOST: 'Processing stopped sending heartbeats to PostgreSQL.',
  JOB_FAILED:
    'The active realtime job failed. Retry or create a new job after fixing the cause.',
  WORKER_STOPPED:
    'No collector worker holds the job lease. Start collector-worker in the pipeline profile.',
  SOURCE_NOT_CONNECTED:
    'Set APP_CLICKHOUSE_DOCKER_URL and APP_CLICKHOUSE_USER/PASSWORD in .env, then recreate the backend.',
  NO_DATA:
    'No posts in ClickHouse yet, or the pipeline has not run. After posts exist, enable tracked hashtags or topics in the shared catalogue so overview charts (tag_minute / topic_minute) fill in.',
};

const CHECKPOINT_ERROR =
  /OffsetOutOfRange|failOnDataLoss|could not read records|not available in Kafka|offset was changed/i;

export function reasonHint(reason: string | null): string | null {
  if (!reason) return null;
  return REASON_HINTS[reason] ?? null;
}

function batchRowsLabel(id: PipelineComponent['id'], rows: number): string {
  if (id === 'processing-sink') {
    return `${rows} interaction${rows === 1 ? '' : 's'} stored`;
  }
  if (id === 'processing-source') {
    return `${rows} post${rows === 1 ? '' : 's'} stored`;
  }
  return `${rows} row${rows === 1 ? '' : 's'}`;
}

function showStreamError(part: PipelineComponent): boolean {
  return part.status === 'stopped' || part.status === 'delayed';
}

export function buildStageDetailLines(part: PipelineComponent): string[] {
  const { details } = part;
  const lines: string[] = [part.message];

  const hint = reasonHint(part.reason);
  if (hint) lines.push(hint);

  if (part.id === 'collector') {
    if (typeof details.job_id === 'number')
      lines.push(
        `Realtime job #${details.job_id} (${String(details.job_status ?? 'unknown')}).`,
      );
    if (typeof details.last_error === 'string' && part.status === 'stopped')
      lines.push(`Job error: ${details.last_error}`);
    return lines;
  }

  if (part.id === 'data') {
    return lines;
  }

  if (typeof details.last_batch_id === 'number') {
    const rows =
      typeof details.last_batch_rows === 'number'
        ? ` (${batchRowsLabel(part.id, details.last_batch_rows)})`
        : '';
    const when =
      typeof details.last_batch_at === 'string'
        ? `, ${ago(details.last_batch_at)}`
        : '';
    lines.push(`Last batch ${details.last_batch_id}${rows}${when}.`);
  }

  if (
    typeof details.dropped_since_start === 'number' &&
    details.dropped_since_start > 0
  ) {
    lines.push(
      `${details.dropped_since_start} record${details.dropped_since_start === 1 ? '' : 's'} dropped since this run started.`,
    );
  }

  if (typeof details.last_error === 'string' && showStreamError(part)) {
    lines.push(`Last error: ${details.last_error}`);
    if (CHECKPOINT_ERROR.test(details.last_error)) {
      lines.push(
        'Checkpoint offsets no longer exist on Kafka — clear processing-live and interaction-sink checkpoints, then restart both streams.',
      );
    }
  }

  return lines;
}

export function briefJobError(error: string | null, max = 120): string | null {
  if (!error?.trim()) return null;
  const line = error.trim().split(/\r?\n/)[0] ?? error;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
