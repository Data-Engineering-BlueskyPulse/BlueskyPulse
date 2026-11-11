import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/watchlist-analytics.api';
import type {
  Watchlist,
  WatchlistQuery,
  WatchlistSource,
  MentionSeries,
} from '../types/watchlist-analytics.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';

export function useWatchlistActivity(selectedId: string | null) {
  const { refresh } = useAuth();
  const preferredTimezone = useRef(
    useViewingPreferences()?.preferences?.timezone,
  );
  const [source, setSource] = useState<Envelope<WatchlistSource> | null>(null);
  const [catalogue, setCatalogue] = useState<Watchlist[]>([]);
  const [draft, setDraft] = useState<WatchlistQuery | null>(null);
  const [applied, setApplied] = useState<WatchlistQuery | null>(null);
  const [result, setResult] = useState<Envelope<MentionSeries> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const sourceRequest = useRef<AbortController | null>(null);
  const dataRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<WatchlistQuery | null>(null);
  const lastApplied = useRef<WatchlistQuery | null>(null);

  const changeDraft = useCallback((query: WatchlistQuery) => {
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
    async (query: WatchlistQuery) => {
      dataRequest.current?.abort();
      const controller = new AbortController();
      dataRequest.current = controller;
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
        const response = await api.getWatchlistSeries(
          normalized,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          lastApplied.current = normalized;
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
    dataRequest.current?.abort();
    const controller = new AbortController();
    sourceRequest.current = controller;
    setIsLoading(true);
    setError(undefined);
    setResult(null);
    setApplied(null);
    setSource(null);
    try {
      const response = await api.getWatchlistMeta(controller.signal);
      const list =
        response.data.available && response.data.capabilities.watchlists
          ? await api.getWatchlistCatalogue(controller.signal)
          : null;
      if (controller.signal.aborted) return;
      setCatalogue(list?.data.items ?? []);
      setSource(response);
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
      dataRequest.current?.abort();
    };
  }, [reloadSource]);

  useEffect(() => {
    if (
      !source?.data.available ||
      !source.data.capabilities.watchlists ||
      !source.data.defaults
    )
      return;
    const id = selectedId ?? catalogue[0]?.id;
    if (!id || !catalogue.some((item) => item.id === id)) {
      dataRequest.current?.abort();
      setDraft(null);
      setApplied(null);
      setResult(null);
      setIsLoading(false);
      setError(
        new Error(
          selectedId !== null
            ? 'The selected watchlist is unavailable. Choose another watchlist.'
            : 'No watchlists are available.',
        ),
      );
      return;
    }
    const window = draftRef.current ?? {
      ...source.data.defaults,
      timezone: preferredTimezone.current ?? source.data.defaults.timezone,
    };
    const query = { ...window, watchlistId: id };
    changeDraft(query);
    void apply({ ...(lastApplied.current ?? query), watchlistId: id });
  }, [selectedId, source, catalogue, changeDraft, apply]);

  useFollowLatestData({
    source,
    draft,
    applied,
    isBusy: isLoading,
    fetchMeta: api.getWatchlistMeta,
    changeDraft: changeDraft,
    apply,
  });
  return {
    source,
    catalogue,
    draft,
    changeDraft,
    applied,
    result: selectedId && applied?.watchlistId !== selectedId ? null : result,
    isLoading,
    error,
    apply,
    reloadSource,
    reportError,
  };
}
