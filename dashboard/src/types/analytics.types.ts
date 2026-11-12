export type Window = {
  from: string;
  to: string;
  timezone: string;
  bucket: 'minute' | 'hour';
};
export type Meta = {
  workspace_id: string;
  source_mode: 'live' | 'fixture';
  fixture_id: string | null;
  window: Window | null;
  unit: string | null;
  last_updated_at: string;
  coverage: { status: string; gaps: unknown[] };
};
export type Envelope<T> = { data: T; meta: Meta };
