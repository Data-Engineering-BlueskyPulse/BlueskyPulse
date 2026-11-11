import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/activity-hours.api';
import { assertActivityHeatmap } from '../lib/activity-hours-context';
import { parseActivityScope } from '../lib/activity-hours-route';
import type {
  HourCatalogue,
  HourSource,
  HourQuery,
  HourResult,
} from '../types/activity-hours.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
export function useActivityHours(parameters: URLSearchParams) {
  const { refresh } = useAuth();
  const preferences = useRef(useViewingPreferences()?.preferences);
  const [source, setSource] = useState<Envelope<HourSource> | null>(null);
  const [catalogue, setCatalogue] = useState<HourCatalogue | null>(null);
  const [draft, setDraft] = useState<HourQuery | null>(null);
  const [applied, setApplied] = useState<HourQuery | null>(null);
  const [result, setResult] = useState<HourResult | null>(null);
  const [error, setError] = useState<unknown>();
  const [isLoading, setIsLoading] = useState(true);
  const [isSelectionValid, setIsSelectionValid] = useState(false);
  const [timezoneNotice, setTimezoneNotice] = useState('');
  const sourceRequest = useRef<AbortController | null>(null);
  const dataRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<HourQuery | null>(null);
  const hasInitializedSelection = useRef(false);
  const selectionKey = parameters.toString();
  const reportError = useCallback(
    async (failure: unknown) => {
      setError(failure);
      if (failure instanceof ApiError && failure.status === 401)
        await refresh();
    },
    [refresh],
  );
  const clearResults = useCallback(() => {
    dataRequest.current?.abort();
    setResult(null);
    setApplied(null);
    setIsLoading(false);
  }, []);
  const changeDraft = useCallback((query: HourQuery) => {
    draftRef.current = query;
    setDraft(query);
  }, []);
  const apply = useCallback(
    async (query: HourQuery) => {
      if (!source?.data.available) return;
      dataRequest.current?.abort();
      const controller = new AbortController();
      dataRequest.current = controller;
      setResult(null);
      setApplied(null);
      setError(undefined);
      setIsLoading(true);
      try {
        const response = await api.getActivityHeatmap(query, controller.signal);
        if (controller.signal.aborted) return;
        assertActivityHeatmap(response, source.meta, query);
        setResult(response);
        setApplied(query);
      } catch (failure) {
        if (!controller.signal.aborted) await reportError(failure);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    },
    [source, reportError],
  );
  const reloadSource = useCallback(async () => {
    sourceRequest.current?.abort();
    clearResults();
    hasInitializedSelection.current = false;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSource(null);
    setCatalogue(null);
    setError(undefined);
    setIsLoading(true);
    try {
      const response = await api.getActivityHourMeta(controller.signal);
      const list =
        response.data.available && response.data.capabilities.heatmap
          ? await api.getActivityHourCatalogue(controller.signal)
          : null;
      if (controller.signal.aborted) return;
      if (
        list &&
        (list.meta.workspace_id !== response.meta.workspace_id ||
          list.meta.fixture_id !== response.meta.fixture_id ||
          list.meta.source_mode !== response.meta.source_mode)
      )
        throw new Error(
          'The activity catalogue must match the current source. Retry the request.',
        );
      setSource(response);
      setCatalogue(list?.data ?? null);
      if (!list) setIsLoading(false);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        await reportError(failure);
      }
    }
  }, [clearResults, reportError]);
  useEffect(() => {
    void reloadSource();
    return () => {
      sourceRequest.current?.abort();
      dataRequest.current?.abort();
    };
  }, [reloadSource]);
  useEffect(() => {
    if (!source?.data.defaults || !catalogue) return;
    const autoApply = !hasInitializedSelection.current;
    hasInitializedSelection.current = true;
    clearResults();
    setIsSelectionValid(false);
    setError(undefined);
    try {
      const scope = parseActivityScope(
        new URLSearchParams(selectionKey),
        catalogue,
        preferences.current?.selected_analytics_topic_ids ?? [],
      );
      const preferred = preferences.current?.timezone;
      const supported =
        preferred && source.data.supported_timezones.includes(preferred);
      setTimezoneNotice(
        preferred && !supported
          ? 'Your saved timezone is not supported for hourly grouping. Using Asia/Ho_Chi_Minh; your preferences are unchanged.'
          : '',
      );
      const query = {
        ...(draftRef.current ?? {
          ...source.data.defaults,
          timezone: supported
            ? preferred
            : preferred
              ? 'Asia/Ho_Chi_Minh'
              : source.data.defaults.timezone,
        }),
        ...scope,
      };
      changeDraft(query);
      setIsSelectionValid(true);
      if (autoApply) void apply(query);
    } catch (failure) {
      void reportError(failure);
    }
  }, [
    source,
    catalogue,
    selectionKey,
    clearResults,
    changeDraft,
    apply,
    reportError,
  ]);
  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getActivityHourMeta,
    changeDraft: changeDraft,
    apply,
  });
  return {
    source,
    catalogue,
    draft,
    applied,
    result,
    error,
    isLoading,
    isSelectionValid,
    timezoneNotice,
    changeDraft,
    clearResults,
    apply,
    reloadSource,
    reportError,
  };
}
