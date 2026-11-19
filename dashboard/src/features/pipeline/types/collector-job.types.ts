export type CollectorJobType = 'realtime' | 'backfill';

export type CollectorJobSummary = {
  id: number;
  name: string;
  job_type: CollectorJobType;
  status: string;
  desired_state: string;
  cursor_seq: number | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type CreateRealtimeJobRequest = {
  name: string;
  collections?: string[];
  operations?: string[];
  kinds?: string[];
  cursor?: number;
  topic?: string;
};

export type CollectorJobsResponse = {
  jobs: CollectorJobSummary[];
};
