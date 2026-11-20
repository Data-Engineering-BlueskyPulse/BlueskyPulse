import { FormEvent, useCallback, useEffect, useState } from 'react';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useToast } from '../../../components/shared/toast-context';
import { displayTime } from '../../../lib/display-time';
import { errorMessage } from '../../../lib/error-message';
import {
  cancelCollectorJob,
  createRealtimeJob,
  listCollectorJobs,
  pauseCollectorJob,
  resumeCollectorJob,
  retryCollectorJob,
  type CollectorJobSummary,
} from '../api/collector-jobs.api';
import { briefJobError } from '../lib/stage-details';

const PRESET_COLLECTIONS = [
  'app.bsky.feed.post',
  'app.bsky.feed.like',
  'app.bsky.feed.repost',
];

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function CollectorJobsPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [jobs, setJobs] = useState<CollectorJobSummary[] | null>(null);
  const [error, setError] = useState<unknown>();
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [collections, setCollections] = useState(PRESET_COLLECTIONS.join(', '));
  const [operations, setOperations] = useState('create');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setError(undefined);
    try {
      setJobs(await listCollectorJobs());
    } catch (failure) {
      setJobs(null);
      setError(failure);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      await createRealtimeJob({
        name: name.trim(),
        collections: splitCsv(collections),
        operations: splitCsv(operations),
        kinds: ['commit'],
      });
      toast.success(
        'Collection job created. A worker will pick it up when running.',
      );
      setShowForm(false);
      setName('');
      await reload();
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  }

  async function action(
    label: string,
    run: () => Promise<void>,
    jobId: number,
  ) {
    try {
      await run();
      toast.success(`${label} requested for job #${jobId}.`);
      await reload();
    } catch (failure) {
      toast.error(errorMessage(failure));
    }
  }

  return (
    <section className="card catalogue-section" aria-label="Collection jobs">
      <header className="flex flex-wrap items-center justify-between gap-[12px] mb-[12px]">
        <PanelHeading />
        <div className="flex gap-[8px]">
          <button
            type="button"
            className="btn btn-sec"
            onClick={() => void reload()}
          >
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowForm((open) => !open)}
            >
              {showForm ? 'Close form' : 'New realtime job'}
            </button>
          )}
        </div>
      </header>

      {error !== undefined && (
        <div className="mb-[12px]">
          <FormFeedback error={error} />
        </div>
      )}

      {!canManage && (
        <p className="muted pipeline-note mb-[12px]">
          You can view jobs here. Creating or controlling jobs requires
          workspace update permission (typically an admin).
        </p>
      )}

      {showForm && canManage && (
        <form
          className="panel-state mb-[16px]"
          onSubmit={(e) => void onCreate(e)}
        >
          <h2 className="text-[1.05rem] font-semibold mb-[8px]">
            New realtime job
          </h2>
          <p className="muted mb-[12px]">
            Writes a row to the collector control plane. Start{' '}
            <code>collector-worker</code> (or run a worker) so the job is
            claimed. Create the job before the processing stream so Kafka{' '}
            <code>latest</code> offsets match.
          </p>
          <label className="field">
            <span>Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="processing-realtime-create"
            />
          </label>
          <label className="field">
            <span>Collections (comma-separated NSIDs)</span>
            <input
              value={collections}
              onChange={(e) => setCollections(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Operations</span>
            <input
              value={operations}
              onChange={(e) => setOperations(e.target.value)}
              placeholder="create"
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create job'}
          </button>
        </form>
      )}

      {jobs === null && error === undefined && (
        <p role="status" className="muted">
          Loading collection jobs…
        </p>
      )}

      {jobs && jobs.length === 0 && (
        <p className="muted">No collection jobs yet.</p>
      )}

      {jobs && jobs.length > 0 && (
        <div
          className="tbl-wrap catalogue-table"
          tabIndex={0}
          role="region"
          aria-label="Collection jobs table"
        >
          <table aria-label="Collection jobs">
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Status</th>
                <th scope="col">Desired</th>
                <th scope="col">Cursor</th>
                <th scope="col">Updated</th>
                <th scope="col">Last error</th>
                {canManage && <th scope="col">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="num">{job.id}</td>
                  <td>{job.name}</td>
                  <td>{job.job_type}</td>
                  <td>{job.status}</td>
                  <td>{job.desired_state}</td>
                  <td className="num">{job.cursor_seq ?? '—'}</td>
                  <td className="catalogue-changed">
                    {displayTime(job.updated_at, browserTimezone())}
                  </td>
                  <td
                    className="pipeline-job-error"
                    title={job.last_error ?? undefined}
                  >
                    {briefJobError(job.last_error) ?? '—'}
                  </td>
                  {canManage && (
                    <td className="flex flex-wrap gap-[6px]">
                      {job.desired_state !== 'running' && (
                        <button
                          type="button"
                          className="btn btn-sec"
                          onClick={() =>
                            void action(
                              'Resume',
                              () => resumeCollectorJob(job.id),
                              job.id,
                            )
                          }
                        >
                          Resume
                        </button>
                      )}
                      {job.desired_state === 'running' &&
                        job.status !== 'completed' && (
                          <button
                            type="button"
                            className="btn btn-sec"
                            onClick={() =>
                              void action(
                                'Pause',
                                () => pauseCollectorJob(job.id),
                                job.id,
                              )
                            }
                          >
                            Pause
                          </button>
                        )}
                      {job.status === 'failed' && (
                        <button
                          type="button"
                          className="btn btn-sec"
                          onClick={() =>
                            void action(
                              'Retry',
                              () => retryCollectorJob(job.id),
                              job.id,
                            )
                          }
                        >
                          Retry
                        </button>
                      )}
                      {job.desired_state !== 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-sec"
                          onClick={() =>
                            void action(
                              'Cancel',
                              () => cancelCollectorJob(job.id),
                              job.id,
                            )
                          }
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="muted pipeline-note mt-[12px]">
        Only one realtime job should be <code>running</code> for the pipeline
        worker. The collector stage above reflects the active job’s lease, not
        every row in this table.
      </p>
    </section>
  );
}

function splitCsv(value: string) {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function PanelHeading() {
  return (
    <div>
      <h2 className="text-[1.15rem] font-semibold m-0">Data collection jobs</h2>
      <p className="muted m-0">
        Jetstream jobs stored in PostgreSQL — same control plane as{' '}
        <code>bluesky-collector job</code>.
      </p>
    </div>
  );
}
