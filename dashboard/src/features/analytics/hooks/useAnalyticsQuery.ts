import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
import { ApiError } from '../../../lib/http';
import type { Envelope } from '../../../types/analytics.types';

type QueryWindow = { from: string; to: string; timezone: string };
type SourceData = { available: boolean; defaults: QueryWindow | null };
type Defaults<S extends SourceData> = NonNullable<S['defaults']>;

export type SelectionContext<S extends SourceData, C> = {
  source: S;
  defaults: Defaults<S>;
  catalogue: C;
  preferences: ViewingPreferences | undefined;
};

// Puts the page selection (URL or route state) on top of a window. Throws when the selection
// does not exist in the catalogue; the message is shown to the viewer.
export type SelectQuery<S extends SourceData, C, Q> = (
  base: Defaults<S>,
  context: SelectionContext<S, C>,
) => Q;

// Static per-page wiring; declare it at module level so its functions stay stable.
export type AnalyticsDefinition<
  S extends SourceData,
  C,
  Q extends Defaults<S>,
  R,
> = {
  fetchMeta: (signal: AbortSignal) => Promise<Envelope<S>>;
  isQueryable: (source: S) => boolean;
  fetchCatalogue: (meta: Envelope<S>, signal: AbortSignal) => Promise<C>;
  fetchResult: (query: Q, signal: AbortSignal) => Promise<R>;
  normalizeQuery?: (query: Q) => Q;
  defaultQuery?: (context: SelectionContext<S, C>) => Defaults<S>;
  // Re-applies the last applied window whenever the selection changes, instead of only once.
  appliesEverySelection?: boolean;
};

// Shared state machine of the analytics pages: load the source metadata and catalogue, turn
// the page selection into a draft, apply it once, and follow new live data afterwards.
export function useAnalyticsQuery<
  S extends SourceData,
  C,
  Q extends Defaults<S>,
  R,
>(
  definition: AnalyticsDefinition<S, C, Q, R>,
  selectQuery: SelectQuery<S, C, Q>,
) {
  const { refresh } = useAuth();
  const viewing = useViewingPreferences();
  const preferences = useRef(viewing?.preferences ?? undefined);
  const [source, setSource] = useState<Envelope<S> | null>(null);
  const [catalogue, setCatalogue] = useState<C | null>(null);
  const [draft, setDraft] = useState<Q | null>(null);
  const [applied, setApplied] = useState<Q | null>(null);
  const [result, setResult] = useState<R | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSelectionValid, setIsSelectionValid] = useState(false);
  const [error, setError] = useState<unknown>();
  const sourceRequest = useRef<AbortController | null>(null);
  const resultRequest = useRef<AbortController | null>(null);
  const draftRef = useRef<Q | null>(null);
  const lastApplied = useRef<Q | null>(null);
  const hasSelected = useRef(false);

  const reportError = useCallback(
    async (failure: unknown) => {
      setError(failure);
      if (failure instanceof ApiError && failure.status === 401)
        await refresh();
    },
    [refresh],
  );
  const changeDraft = useCallback((query: Q) => {
    draftRef.current = query;
    setDraft(query);
  }, []);
  const clearResults = useCallback(() => {
    resultRequest.current?.abort();
    setResult(null);
    setApplied(null);
    setIsLoading(false);
  }, []);

  const apply = useCallback(
    async (query: Q) => {
      if (!source?.data.available) return;
      resultRequest.current?.abort();
      const controller = new AbortController();
      resultRequest.current = controller;
      setResult(null);
      setApplied(null);
      setError(undefined);
      setIsLoading(true);
      try {
        const normalized = definition.normalizeQuery?.(query) ?? query;
        const response = await definition.fetchResult(
          normalized,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        lastApplied.current = normalized;
        setApplied(normalized);
        setResult(response);
        setIsLoading(false);
      } catch (failure) {
        if (controller.signal.aborted) return;
        controller.abort(); // cancels the other requests of a combined result
        setIsLoading(false);
        await reportError(failure);
      }
    },
    [definition, source, reportError],
  );

  const reloadSource = useCallback(async () => {
    sourceRequest.current?.abort();
    clearResults();
    hasSelected.current = false;
    const controller = new AbortController();
    sourceRequest.current = controller;
    setSource(null);
    setCatalogue(null);
    setError(undefined);
    setIsLoading(true);
    try {
      const meta = await definition.fetchMeta(controller.signal);
      const list = definition.isQueryable(meta.data)
        ? await definition.fetchCatalogue(meta, controller.signal)
        : null;
      if (controller.signal.aborted) return;
      setSource(meta);
      setCatalogue(list);
      if (list === null) setIsLoading(false);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setIsLoading(false);
      await reportError(failure);
    }
  }, [definition, clearResults, reportError]);

  useEffect(() => {
    draftRef.current = null;
    setDraft(null);
    void reloadSource();
    return () => {
      sourceRequest.current?.abort();
      resultRequest.current?.abort();
    };
  }, [reloadSource]);

  useEffect(() => {
    const defaults = source?.data.defaults;
    if (!source || !defaults || catalogue === null) return;
    const isFirstSelection = !hasSelected.current;
    hasSelected.current = true;
    clearResults();
    setError(undefined);
    const context = {
      source: source.data,
      defaults,
      catalogue,
      preferences: preferences.current,
    };
    try {
      const base =
        draftRef.current ??
        definition.defaultQuery?.(context) ??
        withPreferredTimezone(context.defaults, context.preferences);
      const query = selectQuery(base, context);
      setIsSelectionValid(true);
      changeDraft(query);
      if (definition.appliesEverySelection)
        void apply(selectQuery(lastApplied.current ?? query, context));
      else if (isFirstSelection) void apply(query);
    } catch (failure) {
      setIsSelectionValid(false);
      void reportError(failure);
    }
  }, [
    definition,
    source,
    catalogue,
    selectQuery,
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
    fetchMeta: definition.fetchMeta,
    changeDraft,
    apply,
  });

  return {
    source,
    catalogue,
    draft,
    changeDraft,
    applied,
    result,
    isLoading,
    isSelectionValid,
    error,
    apply,
    clearResults,
    reloadSource,
    reportError,
  };
}

function withPreferredTimezone<D extends QueryWindow>(
  defaults: D,
  preferences: ViewingPreferences | undefined,
): D {
  return { ...defaults, timezone: preferences?.timezone ?? defaults.timezone };
}

function withNormalizedTimezone<Q extends QueryWindow>(
  query: Q,
  unsupported: () => Error,
): Q {
  const timezone = normalizeTimezone(query.timezone);
  if (!timezone) throw unsupported();
  return { ...query, timezone };
}

export const requireIanaTimezone = <Q extends QueryWindow>(query: Q) =>
  withNormalizedTimezone(
    query,
    () =>
      new Error(
        'Choose a supported IANA timezone, such as UTC or Asia/Ho_Chi_Minh.',
      ),
  );

export const requireDisplayTimezone = <Q extends QueryWindow>(query: Q) =>
  withNormalizedTimezone(
    query,
    () =>
      new ApiError(
        400,
        'VALIDATION_ERROR',
        'Choose a supported display timezone.',
        { timezone: 'Use an IANA timezone such as UTC.' },
      ),
  );
