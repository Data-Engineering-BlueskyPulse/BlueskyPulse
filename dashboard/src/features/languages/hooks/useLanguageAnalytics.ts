import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/language-analytics.api';
import { parseLanguageSelection } from '../lib/language-selection';
import {
  assertMatchingLanguageResults,
  type LanguageResults,
} from '../lib/language-context';
import type {
  LanguageCatalogue,
  LanguageQuery,
  LanguageSource,
} from '../types/language-analytics.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';

export function useLanguageAnalytics(parameters: URLSearchParams) {
  const { refresh, state } = useAuth();
  const accountKey =
    state.status === 'authenticated'
      ? `${state.session.user.id}:${state.workspace?.id}`
      : state.status;
  const preferredTimezone = useRef(
    useViewingPreferences()?.preferences?.timezone,
  );
  const [source, setSource] = useState<Envelope<LanguageSource> | null>(null);
  const [catalogue, setCatalogue] = useState<LanguageCatalogue | null>(null);
  const [draft, setDraft] = useState<LanguageQuery | null>(null);
  const [applied, setApplied] = useState<LanguageQuery | null>(null);
  const [results, setResults] = useState<LanguageResults | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const [isSelectionValid, setIsSelectionValid] = useState(false);
  const sourceRequest = useRef<AbortController | null>(null);
  const resultRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<LanguageQuery | null>(null);
  const initialized = useRef(false);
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
    resultRequest.current?.abort();
    setResults(null);
    setApplied(null);
    setIsLoading(false);
  }, []);
  const changeDraft = useCallback((query: LanguageQuery) => {
    draftRef.current = query;
    setDraft(query);
  }, []);
  const apply = useCallback(
    async (query: LanguageQuery) => {
      if (!source) return;
      resultRequest.current?.abort();
      const controller = new AbortController();
      resultRequest.current = controller;
      setIsLoading(true);
      setResults(null);
      setApplied(null);
      setError(undefined);
      try {
        const timezone = normalizeTimezone(query.timezone);
        if (!timezone)
          throw new ApiError(
            400,
            'VALIDATION_ERROR',
            'Choose a supported display timezone.',
            { timezone: 'Use an IANA timezone such as UTC.' },
          );
        const normalized = { ...query, timezone };
        const [comparison, series] = await Promise.all([
          api.getLanguageComparison(normalized, controller.signal),
          api.getLanguageSeries(normalized, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        const next = { comparison, series };
        assertMatchingLanguageResults(next, {
          meta: source.meta,
          query: normalized,
        });
        setApplied(normalized);
        setResults(next);
      } catch (failure) {
        if (!controller.signal.aborted) {
          controller.abort();
          await reportError(failure);
          setIsLoading(false);
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    },
    [source, reportError],
  );
  const reloadSource = useCallback(async () => {
    sourceRequest.current?.abort();
    clearResults();
    initialized.current = false;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSource(null);
    setCatalogue(null);
    setError(undefined);
    setIsLoading(true);
    try {
      const response = await api.getLanguageMeta(controller.signal);
      const list =
        response.data.available &&
        response.data.capabilities.comparison &&
        response.data.capabilities.series
          ? await api.getLanguageCatalogue(controller.signal)
          : null;
      if (controller.signal.aborted) return;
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
    draftRef.current = null;
    setDraft(null);
    void reloadSource();
    return () => {
      sourceRequest.current?.abort();
      resultRequest.current?.abort();
    };
  }, [reloadSource, accountKey]);
  useEffect(() => {
    if (!source?.data.defaults || !catalogue) return;
    const shouldApply = !initialized.current;
    initialized.current = true;
    clearResults();
    setError(undefined);
    try {
      const selected = parseLanguageSelection(
        new URLSearchParams(selectionKey),
        source.data.defaults,
        catalogue,
      );
      const query = {
        ...(draftRef.current ?? {
          ...source.data.defaults,
          timezone: preferredTimezone.current ?? source.data.defaults.timezone,
        }),
        ...selected,
      };
      setIsSelectionValid(true);
      changeDraft(query);
      if (shouldApply) void apply(query);
    } catch (failure) {
      setIsSelectionValid(false);
      setError(failure);
    }
  }, [source, catalogue, selectionKey, clearResults, changeDraft, apply]);
  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getLanguageMeta,
    changeDraft: changeDraft,
    apply,
  });
  return {
    source,
    catalogue,
    draft,
    applied,
    results,
    isLoading,
    error,
    isSelectionValid,
    changeDraft,
    clearResults,
    apply,
    reloadSource,
    reportError,
  };
}
