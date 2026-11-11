import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/top-posts.api';
import type {
  PostCatalogue,
  PostRanking,
  TopPostsQuery,
  TopPostsSource,
  PostScope,
} from '../types/top-posts.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
export function useTopPosts(
  selectedScope: string | null,
  selectedLabel: string | null,
) {
  const { refresh } = useAuth();
  const preferredTimezone = useRef(
    useViewingPreferences()?.preferences?.timezone,
  );
  const [source, setSource] = useState<Envelope<TopPostsSource> | null>(null);
  const [catalogue, setCatalogue] = useState<PostCatalogue | null>(null);
  const [draft, setDraft] = useState<TopPostsQuery | null>(null);
  const [applied, setApplied] = useState<TopPostsQuery | null>(null);
  const [result, setResult] = useState<Envelope<PostRanking> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSelectionValid, setIsSelectionValid] = useState(false);
  const [error, setError] = useState<unknown>();
  const sourceRequest = useRef<AbortController | null>(null);
  const rankingRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<TopPostsQuery | null>(null);
  const initialized = useRef(false);
  const changeDraft = useCallback((query: TopPostsQuery) => {
    draftRef.current = query;
    setDraft(query);
  }, []);
  const reportError = useCallback(
    async (failure: unknown) => {
      setError(failure);
      if (failure instanceof ApiError && failure.status === 401)
        await refresh();
    },
    [refresh],
  );
  const apply = useCallback(
    async (query: TopPostsQuery) => {
      rankingRequest.current?.abort();
      const controller = new AbortController();
      rankingRequest.current = controller;
      setIsLoading(true);
      setError(undefined);
      setApplied(null);
      setResult(null);
      try {
        const timezone = normalizeTimezone(query.timezone);
        if (!timezone)
          throw new Error(
            'Choose a supported IANA timezone, such as UTC or Asia/Ho_Chi_Minh.',
          );
        const normalized = { ...query, timezone };
        const response = await api.getPostRanking(
          normalized,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setApplied(normalized);
          setResult(response);
        }
      } catch (failure) {
        if (!controller.signal.aborted) await reportError(failure);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    },
    [reportError],
  );
  const reloadSource = useCallback(async () => {
    sourceRequest.current?.abort();
    rankingRequest.current?.abort();
    initialized.current = false;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSource(null);
    setCatalogue(null);
    setApplied(null);
    setResult(null);
    setError(undefined);
    setIsLoading(true);
    try {
      const response = await api.getTopPostsMeta(controller.signal);
      const list =
        response.data.available && response.data.capabilities.top_posts
          ? await api.getPostCatalogue(controller.signal)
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
  }, [reportError]);
  useEffect(() => {
    void reloadSource();
    return () => {
      sourceRequest.current?.abort();
      rankingRequest.current?.abort();
    };
  }, [reloadSource]);
  useEffect(() => {
    if (!source?.data.defaults || !catalogue) return;
    const shouldApply = !initialized.current;
    initialized.current = true;
    const scope = selectedScope ?? 'all';
    const labels = scope === 'topic' ? catalogue.topics : catalogue.hashtags;
    const isValid =
      scope === 'all'
        ? selectedLabel === null
        : (scope === 'topic' || scope === 'hashtag') &&
          labels.some((label) => label.id === selectedLabel);
    setIsSelectionValid(isValid);
    rankingRequest.current?.abort();
    setApplied(null);
    setResult(null);
    setIsLoading(false);
    setError(undefined);
    if (!isValid) {
      setError(
        new Error(
          'The selected post scope is unavailable. Choose a valid scope and label.',
        ),
      );
      return;
    }
    const defaults = {
      ...source.data.defaults,
      timezone: preferredTimezone.current ?? source.data.defaults.timezone,
    };
    const query = {
      ...(draftRef.current ?? defaults),
      scope: scope as PostScope,
      label: scope === 'all' ? null : selectedLabel,
    };
    changeDraft(query);
    if (shouldApply) void apply(query);
  }, [source, catalogue, selectedScope, selectedLabel, changeDraft, apply]);
  const matchesSelection =
    applied?.scope === (selectedScope ?? 'all') &&
    applied?.label === selectedLabel;
  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getTopPostsMeta,
    changeDraft: changeDraft,
    apply,
  });
  return {
    source,
    catalogue,
    draft,
    changeDraft,
    applied,
    result: matchesSelection ? result : null,
    isLoading,
    isSelectionValid,
    error,
    apply,
    reloadSource,
    reportError,
  };
}
