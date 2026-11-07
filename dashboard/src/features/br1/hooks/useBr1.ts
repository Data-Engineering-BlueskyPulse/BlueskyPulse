import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { ApiError } from '../../../lib/http';
import * as api from '../api/br1.api';
import type { Envelope } from '../../../types/analytics.types';
import type { Query, Source, Label, Series, Rank } from '../types/br1.types';
export function useBr1() {
  const { refresh } = useAuth();
  const [source, setSource] = useState<Envelope<Source> | null>(null);
  const [draft, setDraft] = useState<Query | null>(null);
  const [applied, setApplied] = useState<Query | null>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [result, setResult] = useState<{
    series: Series[];
    top: Rank[];
    updated: string;
  } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<unknown>();
  const analyticsRequest = useRef<AbortController | null>(null);
  const labelRequest = useRef<AbortController | null>(null);
  const handleRequestError = useCallback(
    async (e: unknown) => {
      setError(e);
      if (e instanceof ApiError && (e.status === 401 || e.status === 403))
        await refresh();
    },
    [refresh],
  );
  const execute = useCallback(
    async (query: Query) => {
      analyticsRequest.current?.abort();
      const controller = new AbortController();
      analyticsRequest.current = controller;
      setBusy(true);
      setError(undefined);
      setResult(null);
      setApplied(null);
      try {
        validateBrowserTimezone(query.timezone);

        const [series, top] = await Promise.all([
          api.getSeries(query, controller.signal),
          api.getTop(query, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          setApplied(query);
          setResult({
            series: series.data.series,
            top: top.data.items,
            updated: series.meta.last_updated_at,
          });
        }
      } catch (e) {
        if (!controller.signal.aborted) await handleRequestError(e);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [handleRequestError],
  );
  const bootstrap = useCallback(async () => {
    analyticsRequest.current?.abort();
    const controller = new AbortController();
    analyticsRequest.current = controller;
    setBusy(true);
    setError(undefined);
    setResult(null);
    setSource(null);
    try {
      const meta = await api.getMeta(controller.signal);
      if (controller.signal.aborted) return;
      setSource(meta);
      if (meta.data.available && meta.data.defaults) {
        const list = await api.getLabels(
          meta.data.defaults.kind,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setLabels(list.data.labels);
        setDraft(meta.data.defaults);
        await execute(meta.data.defaults);
      } else setBusy(false);
    } catch (e) {
      if (!controller.signal.aborted) {
        setBusy(false);
        await handleRequestError(e);
      }
    }
  }, [execute, handleRequestError]);
  useEffect(() => {
    void bootstrap();
    return () => {
      analyticsRequest.current?.abort();
      labelRequest.current?.abort();
    };
  }, [bootstrap]);
  async function kind(kind: Query['kind']) {
    if (!draft) return;
    analyticsRequest.current?.abort();
    labelRequest.current?.abort();
    const controller = new AbortController();
    labelRequest.current = controller;
    setResult(null);
    setApplied(null);
    setLabels([]);
    setBusy(true);
    setError(undefined);
    setDraft({ ...draft, kind, labels: [] });
    try {
      const list = await api.getLabels(kind, controller.signal);
      if (!controller.signal.aborted) {
        setLabels(list.data.labels);
        setDraft({
          ...draft,
          kind,
          labels: list.data.labels.length ? [list.data.labels[0].id] : [],
        });
      }
    } catch (e) {
      if (!controller.signal.aborted) await handleRequestError(e);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return {
    source,
    draft,
    setDraft,
    applied,
    labels,
    result,
    busy,
    error,
    execute,
    bootstrap,
    kind,
    fail: handleRequestError,
  };
}

function validateBrowserTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
  } catch {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'This timezone is not supported by your browser.',
      { timezone: 'Choose an IANA timezone, such as Asia/Ho_Chi_Minh or UTC.' },
    );
  }
}
