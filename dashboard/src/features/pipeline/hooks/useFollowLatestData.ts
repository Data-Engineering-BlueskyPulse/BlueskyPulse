import { useEffect, useRef, useState } from 'react';
import { usePipelineStatus } from './pipeline-context';

type Window = { from: string; to: string };
type Source = {
  meta: { source_mode: string };
  data: { available: boolean; defaults: Window | null };
};

// The pipeline status can report newer data before the source's own metadata does, so a
// window that did not advance is checked again a few times before waiting for the next report.
export const RETRY_MS = 15000;
const MAX_RETRIES = 4;

const time = (instant: string) => Date.parse(instant);
const sameWindow = (a: Window, b: Window) =>
  time(a.from) === time(b.from) && time(a.to) === time(b.to);

// Same span, ending at `to`, written like the backend writes instants (no ".000").
function shifted<Q extends Window>(query: Q, to: string): Q {
  const from = new Date(time(to) - (time(query.to) - time(query.from)));
  return { ...query, from: from.toISOString().replace('.000Z', 'Z'), to };
}

// A live page that shows the latest window follows new data: when the pipeline status reports
// that stored data advanced, the same window moves forward and is applied again, and the form
// moves with it so a later Apply does not send the old window back. A page whose window the
// viewer moved, or that is still loading, is left alone.
export function useFollowLatestData<Q extends Window>({
  source,
  draft,
  applied,
  isBusy,
  fetchMeta,
  changeDraft,
  apply,
}: {
  source: Source | null;
  draft: Q | null;
  applied: Q | null;
  isBusy: boolean;
  fetchMeta: (signal: AbortSignal) => Promise<Source>;
  changeDraft: (query: Q) => void;
  apply: (query: Q) => Promise<void> | void;
}) {
  const through = usePipelineStatus().status?.data_through ?? null;
  const seenThrough = useRef<string | null>(null);
  const latestEnd = useRef<string | null>(null);
  const latestDraft = useRef(draft);
  const request = useRef<AbortController | null>(null);
  const retry = useRef<{
    timer?: ReturnType<typeof setTimeout>;
    count: number;
  }>({
    count: 0,
  });
  const [isDue, setIsDue] = useState(false);
  const live = source?.meta.source_mode === 'live' && source.data.available;

  useEffect(() => {
    latestDraft.current = draft;
  }, [draft]);

  useEffect(() => {
    latestEnd.current = source?.data.defaults?.to ?? null;
  }, [source]);

  useEffect(() => {
    if (through === null) return;
    const before = seenThrough.current;
    seenThrough.current = through;
    if (before === null || before === through) return;
    retry.current.count = 0;
    setIsDue(true);
  }, [through]);

  useEffect(() => {
    if (!isDue || !live || !applied || isBusy) return;
    setIsDue(false);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    void fetchMeta(controller.signal)
      .then((meta) => {
        const end = meta.data.defaults?.to;
        const known = latestEnd.current;
        if (controller.signal.aborted || !end || !known) return;
        if (time(end) <= time(known)) {
          if (retry.current.count++ < MAX_RETRIES) {
            clearTimeout(retry.current.timer);
            retry.current.timer = setTimeout(() => setIsDue(true), RETRY_MS);
          }
          return;
        }
        latestEnd.current = end;
        if (time(applied.to) !== time(known)) return;
        const next = shifted(applied, end);
        const form = latestDraft.current;
        if (form && sameWindow(form, applied))
          changeDraft({ ...form, from: next.from, to: next.to });
        void apply(next);
      })
      .catch(() => {
        /* The next change of the stored data tries again. */
      });
  }, [isDue, live, applied, isBusy, fetchMeta, changeDraft, apply]);

  // Clearing the due flag re-runs the effect above, so only leaving the page cancels work.
  useEffect(() => {
    const waiting = retry.current;
    return () => {
      request.current?.abort();
      clearTimeout(waiting.timer);
    };
  }, []);
}
