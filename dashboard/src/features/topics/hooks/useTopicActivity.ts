import { useCallback, useEffect, useRef, useState } from 'react';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { applyViewingPreferences } from '../lib/viewing-preferences';
import { useAuth } from '../../auth/hooks/auth-context';
import { ApiError } from '../../../lib/http';
import * as api from '../api/topic-activity.api';
import type { Envelope } from '../../../types/analytics.types';
import type {
  TopicActivityQuery,
  TopicAnalyticsSource,
  TopicLabel,
  PostVolumeSeries,
  TopicRanking,
} from '../types/topic-activity.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
export function useTopicActivity() {
  const { refresh } = useAuth();
  const initialPreferences = useRef(
    useViewingPreferences()?.preferences ?? null,
  );
  const [source, setSource] = useState<Envelope<TopicAnalyticsSource> | null>(
    null,
  );
  const [draft, setDraft] = useState<TopicActivityQuery | null>(null);
  const [applied, setApplied] = useState<TopicActivityQuery | null>(null);
  const [labels, setLabels] = useState<TopicLabel[]>([]);
  const [result, setResult] = useState<{
    series: PostVolumeSeries[];
    top: TopicRanking[];
    updated: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const analyticsRequest = useRef<AbortController | null>(null);
  const labelRequest = useRef<AbortController | null>(null);
  const handleRequestError = useCallback(
    async (failure: unknown) => {
      setError(failure);
      if (failure instanceof ApiError && failure.status === 401)
        await refresh();
    },
    [refresh],
  );
  const apply = useCallback(
    async (query: TopicActivityQuery) => {
      analyticsRequest.current?.abort();
      const controller = new AbortController();
      analyticsRequest.current = controller;
      setIsLoading(true);
      setError(undefined);
      setResult(null);
      setApplied(null);
      try {
        validateBrowserTimezone(query.timezone);

        const [series, top] = await Promise.all([
          api.getPostVolumeSeries(query, controller.signal),
          api.getTopicRankings(query, controller.signal),
        ]);
        if (!controller.signal.aborted) {
          setApplied(query);
          setResult({
            series: series.data.series,
            top: top.data.items,
            updated: series.meta.last_updated_at,
          });
        }
      } catch (failure) {
        if (!controller.signal.aborted) await handleRequestError(failure);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    },
    [handleRequestError],
  );
  const reloadSource = useCallback(async () => {
    analyticsRequest.current?.abort();
    const controller = new AbortController();
    analyticsRequest.current = controller;
    setIsLoading(true);
    setError(undefined);
    setResult(null);
    setSource(null);
    try {
      const meta = await api.getTopicAnalyticsMeta(controller.signal);
      if (controller.signal.aborted) return;
      setSource(meta);
      if (meta.data.available && meta.data.defaults) {
        const list = await api.getTopicLabels(
          meta.data.defaults.kind,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setLabels(list.data.labels);
        const query = applyViewingPreferences(
          meta.data.defaults,
          list.data.labels,
          initialPreferences.current,
        );
        setDraft(query);
        await apply(query);
      } else setIsLoading(false);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        await handleRequestError(failure);
      }
    }
  }, [apply, handleRequestError]);
  useEffect(() => {
    void reloadSource();
    return () => {
      analyticsRequest.current?.abort();
      labelRequest.current?.abort();
    };
  }, [reloadSource]);
  async function changeLabelKind(kind: TopicActivityQuery['kind']) {
    if (!draft) return;
    analyticsRequest.current?.abort();
    labelRequest.current?.abort();
    const controller = new AbortController();
    labelRequest.current = controller;
    setResult(null);
    setApplied(null);
    setLabels([]);
    setIsLoading(true);
    setError(undefined);
    setDraft({ ...draft, kind, labels: [] });
    try {
      const list = await api.getTopicLabels(kind, controller.signal);
      if (!controller.signal.aborted) {
        setLabels(list.data.labels);
        setDraft({
          ...draft,
          kind,
          labels: list.data.labels.length ? [list.data.labels[0].id] : [],
        });
      }
    } catch (failure) {
      if (!controller.signal.aborted) await handleRequestError(failure);
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }
  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getTopicAnalyticsMeta,
    changeDraft: setDraft,
    apply,
  });
  return {
    source,
    draft,
    setDraft,
    applied,
    labels,
    result,
    isLoading,
    error,
    apply,
    reloadSource,
    changeLabelKind,
    reportError: handleRequestError,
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
