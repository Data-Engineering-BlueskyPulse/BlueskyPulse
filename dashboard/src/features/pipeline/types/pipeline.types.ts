export type PipelineState =
  | 'healthy'
  | 'paused'
  | 'unknown'
  | 'delayed'
  | 'stopped';

export type PipelineComponent = {
  id: 'collector' | 'processing-source' | 'processing-sink' | 'data';
  status: PipelineState;
  last_seen_at: string | null;
  reason: string | null;
  message: string;
  details: Record<string, unknown>;
};

export type PipelineStatus = {
  overall: PipelineState;
  checked_at: string;
  data_through: string | null;
  components: PipelineComponent[];
};
