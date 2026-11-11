import { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import type {
  OverviewContext,
  OverviewSelection,
  OverviewSource,
  TopicOptions,
} from '../types/overview.types';
import { ApiError } from '../../../lib/http';
import {
  parseOverviewSelection,
  serializeOverviewSelection,
  resolveOverviewWindow,
} from '../lib/overview-selection';
const now = () => new Date();
export function useOverviewFilters({
  topicSource,
  preferences,
  parameters,
  onParameters,
  onApply,
  workspaceId,
}: {
  topicSource: OverviewSource<TopicOptions> | null;
  preferences: ViewingPreferences;
  parameters: URLSearchParams;
  onParameters: (value: URLSearchParams) => void;
  onApply: (context: OverviewContext | null) => void;
  workspaceId: string;
}) {
  const initialPreferences = useRef({
    ...preferences,
    preferred_languages: [...preferences.preferred_languages],
    selected_analytics_topic_ids: [...preferences.selected_analytics_topic_ids],
  });
  const [focusErrors, setFocusErrors] = useState(false);
  const [draft, setDraft] = useState<OverviewSelection | null>(null);
  const [error, setError] = useState<unknown>();
  const [notices, setNotices] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const initialized = useRef(false);
  const lastHandledRoute = useRef<string | null>(null);
  const appliedContext = useRef<OverviewContext | null>(null);
  const routeKey = parameters.toString();
  const commit = useCallback(
    (selection: OverviewSelection, origin: OverviewContext['origin']) => {
      if (!topicSource?.available) return;
      assertSourceSupportsRange(selection, topicSource.meta.source_mode);
      const context: OverviewContext = {
        ...selection,
        topics: [...selection.topics],
        generation: ++generation.current,
        origin,
        workspaceId,
        sourceMode: topicSource.meta.source_mode,
        preferredLanguages: [...initialPreferences.current.preferred_languages],
      };
      appliedContext.current = context;
      onApply(context);
    },
    [topicSource, workspaceId, onApply],
  );
  useEffect(() => {
    if (!topicSource?.available) return;
    if (initialized.current && lastHandledRoute.current === routeKey) return;
    const origin = initialized.current ? 'history' : 'initial';
    initialized.current = true;
    lastHandledRoute.current = routeKey;
    setFocusErrors(false);
    setError(undefined);
    try {
      const parsed = parseOverviewSelection(
        new URLSearchParams(routeKey),
        initialPreferences.current,
        topicSource.options,
        now(),
      );
      setDraft(parsed.selection);
      setNotices(parsed.notices);
      commit(parsed.selection, origin);
    } catch (failure) {
      setError(failure);
      appliedContext.current = null;
      onApply(null);
      try {
        setDraft(
          parseOverviewSelection(
            new URLSearchParams(),
            initialPreferences.current,
            topicSource.options,
            now(),
          ).selection,
        );
      } catch {
        setDraft(null);
      }
    }
  }, [topicSource, routeKey, revision, commit, onApply]);
  const changeDraft = useCallback(
    (selection: OverviewSelection) => setDraft(selection),
    [],
  );
  const apply = useCallback(() => {
    if (!draft || !topicSource?.available) return;
    setFocusErrors(true);
    setError(undefined);
    try {
      const parsed = parseOverviewSelection(
        serializeOverviewSelection(draft),
        initialPreferences.current,
        topicSource.options,
        now(),
      );
      assertSourceSupportsRange(parsed.selection, topicSource.meta.source_mode);
      const canonical = serializeOverviewSelection(parsed.selection);
      lastHandledRoute.current = canonical.toString();
      onParameters(canonical);
      setDraft(parsed.selection);
      setNotices(parsed.notices);
      commit(parsed.selection, 'apply');
    } catch (failure) {
      setError(failure);
    }
  }, [draft, topicSource, onParameters, commit]);
  const followLatestWindow = useCallback(
    (selection: OverviewSelection) => commit(selection, 'refresh'),
    [commit],
  );
  const moveCurrentWindowToNow = useCallback(() => {
    const previous = appliedContext.current;
    if (
      !previous ||
      previous.range !== 'last24h' ||
      previous.sourceMode !== 'live'
    )
      return;
    const context = {
      ...previous,
      ...resolveOverviewWindow('last24h', '', '', now()),
      generation: ++generation.current,
      origin: 'refresh' as const,
    };
    appliedContext.current = context;
    onApply(context);
  }, [onApply]);
  const invalidateContext = useCallback(() => {
    initialized.current = false;
    lastHandledRoute.current = null;
    appliedContext.current = null;
    setDraft(null);
    setError(undefined);
    onApply(null);
    setRevision((value) => value + 1);
  }, [onApply]);
  const reportFieldError = useCallback((failure: ApiError) => {
    setFocusErrors(true);
    setError(failure);
  }, []);
  return {
    draft,
    error,
    focusErrors,
    notices,
    changeDraft,
    apply,
    followLatestWindow,
    moveCurrentWindowToNow,
    invalidateContext,
    reportFieldError,
  };
}

function assertSourceSupportsRange(
  selection: OverviewSelection,
  sourceMode: OverviewContext['sourceMode'],
) {
  if (selection.range === 'last24h' && sourceMode !== 'live')
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Use a fixed window for demo data.',
      { range: 'The current window requires a connected live source.' },
    );
}
