import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/author-analytics.api';
import { assertAuthorRankingContext } from '../lib/author-context';
import type {
  AuthorCatalogue,
  AuthorRanking,
  AuthorRankingQuery,
  AuthorSource,
} from '../types/author-analytics.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
export function useAuthorRanking(parameters: URLSearchParams) {
  const { refresh, state } = useAuth();
  const accountKey =
    state.status === 'authenticated'
      ? `${state.session.user.id}:${state.workspace?.id}`
      : state.status;
  const preferredTimezone = useRef(
    useViewingPreferences()?.preferences?.timezone,
  );
  const [source, setSource] = useState<Envelope<AuthorSource> | null>(null);
  const [catalogue, setCatalogue] = useState<AuthorCatalogue | null>(null);
  const [draft, setDraft] = useState<AuthorRankingQuery | null>(null);
  const [applied, setApplied] = useState<AuthorRankingQuery | null>(null);
  const [result, setResult] = useState<Envelope<AuthorRanking> | null>(null);
  const [error, setError] = useState<unknown>();
  const [isLoading, setIsLoading] = useState(true);
  const [isSelectionValid, setIsSelectionValid] = useState(false);
  const sourceRequest = useRef<AbortController | null>(null);
  const rankingRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<AuthorRankingQuery | null>(null);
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
    rankingRequest.current?.abort();
    setResult(null);
    setApplied(null);
    setIsLoading(false);
  }, []);
  const changeDraft = useCallback((query: AuthorRankingQuery) => {
    draftRef.current = query;
    setDraft(query);
  }, []);
  const apply = useCallback(
    async (query: AuthorRankingQuery) => {
      if (!source) return;
      rankingRequest.current?.abort();
      const controller = new AbortController();
      rankingRequest.current = controller;
      setResult(null);
      setApplied(null);
      setError(undefined);
      setIsLoading(true);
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
        const response = await api.getAuthorRanking(
          normalized,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        assertAuthorRankingContext(response, {
          meta: source.meta,
          query: normalized,
        });
        setApplied(normalized);
        setResult(response);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          await reportError(failure);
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
    hasInitializedSelection.current = false;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSource(null);
    setCatalogue(null);
    setError(undefined);
    setIsLoading(true);
    try {
      const response = await api.getAuthorMeta(controller.signal);
      const list =
        response.data.available && response.data.capabilities.ranking
          ? await api.getAuthorCatalogue(controller.signal)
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
      rankingRequest.current?.abort();
    };
  }, [reloadSource, accountKey]);
  useEffect(() => {
    if (!source?.data.defaults || !catalogue) return;
    const shouldApply = !hasInitializedSelection.current;
    hasInitializedSelection.current = true;
    clearResults();
    setError(undefined);
    const selection = new URLSearchParams(selectionKey);
    const topic = selection.has('topic')
      ? selection.get('topic')
      : source.data.defaults.topic_id;
    const selectedTopic = catalogue.topics.find((item) => item.id === topic);
    const isValid =
      selection.getAll('topic').length <= 1 && Boolean(selectedTopic);
    setIsSelectionValid(isValid);
    if (!isValid || !selectedTopic) {
      setError(
        new Error('The selected topic is unavailable. Choose a valid topic.'),
      );
      return;
    }
    const query = {
      ...(draftRef.current ?? {
        ...source.data.defaults,
        timezone: preferredTimezone.current ?? source.data.defaults.timezone,
      }),
      topic_id: selectedTopic.id,
    };
    changeDraft(query);
    if (shouldApply) void apply(query);
  }, [source, catalogue, selectionKey, clearResults, changeDraft, apply]);
  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getAuthorMeta,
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
    changeDraft,
    clearResults,
    apply,
    reloadSource,
    reportError,
  };
}
