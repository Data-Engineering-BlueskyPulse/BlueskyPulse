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
  const [result, setResult] = useState<{ series: Series[]; top: Rank[]; updated: string } | null>(null);
  const [busy, setBusy] = useState(true); const [error, setError] = useState<unknown>();
  const current = useRef<AbortController | null>(null);
  const labelRequest = useRef<AbortController | null>(null);
  const fail = useCallback(async (e: unknown) => { setError(e); if (e instanceof ApiError && (e.status === 401 || e.status === 403)) await refresh(); }, [refresh]);
  const execute = useCallback(async (q: Query) => {
    current.current?.abort(); const controller = new AbortController(); current.current = controller;
    setBusy(true); setError(undefined); setResult(null); setApplied(null);
    try {
      try { new Intl.DateTimeFormat('vi-VN', { timeZone: q.timezone }).format(); }
      catch { throw new ApiError(400, 'VALIDATION_ERROR', 'Múi giờ không được trình duyệt hỗ trợ.', { timezone: 'Chọn timezone IANA, ví dụ Asia/Ho_Chi_Minh hoặc UTC.' }); }

      const [series, top] = await Promise.all([api.getSeries(q, controller.signal), api.getTop(q, controller.signal)]);
      if (!controller.signal.aborted) { setApplied(q); setResult({ series: series.data.series, top: top.data.items, updated: series.meta.last_updated_at }); }
    } catch (e) { if (!controller.signal.aborted) await fail(e); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }, [fail]);
  const bootstrap = useCallback(async () => {
    current.current?.abort(); const controller = new AbortController(); current.current = controller;
    setBusy(true); setError(undefined); setResult(null); setSource(null);
    try {
      const meta = await api.getMeta(controller.signal);
      if (controller.signal.aborted) return;
      setSource(meta);
      if (meta.data.available && meta.data.defaults) {
        const list = await api.getLabels(meta.data.defaults.kind, controller.signal);
        if (controller.signal.aborted) return;
        setLabels(list.data.labels); setDraft(meta.data.defaults); await execute(meta.data.defaults);
      } else setBusy(false);
    } catch (e) { if (!controller.signal.aborted) { setBusy(false); await fail(e); } }
  }, [execute, fail]);
  useEffect(() => { void bootstrap(); return () => { current.current?.abort(); labelRequest.current?.abort(); }; }, [bootstrap]);
  async function kind(kind: Query['kind']) {
    if (!draft) return;
    current.current?.abort(); labelRequest.current?.abort(); const controller = new AbortController(); labelRequest.current = controller;
    setResult(null); setApplied(null); setLabels([]); setBusy(true); setError(undefined);
    setDraft({ ...draft, kind, labels: [] });
    try { const list = await api.getLabels(kind, controller.signal); if (!controller.signal.aborted) { setLabels(list.data.labels); setDraft({ ...draft, kind, labels: list.data.labels.length ? [list.data.labels[0].id] : [] }); } }
    catch (e) { if (!controller.signal.aborted) await fail(e); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return { source, draft, setDraft, applied, labels, result, busy, error, execute, bootstrap, kind, fail };
}
