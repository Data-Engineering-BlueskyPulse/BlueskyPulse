import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import { ApiError } from '../../../lib/http';
import {
  topicProvider,
  postProvider,
  languageProvider,
  authorProvider,
} from '../api/overview.api';
import type {
  OverviewContext,
  OverviewSelection,
} from '../types/overview.types';
import { SourceWorkspaceError, useOverviewPanel } from './useOverviewPanel';
import { useOverviewFilters } from './useOverviewFilters';
import { getTopicAnalyticsMeta } from '../../topics/api/topic-activity.api';
import { useFollowLatestData } from '../../pipeline/hooks/useFollowLatestData';
import { usePipelineStatus } from '../../pipeline/hooks/pipeline-context';
export function useOverviewDashboard({
  workspaceId,
  preferences,
  parameters,
  onParameters,
  refreshAuth,
}: {
  workspaceId: string;
  preferences: ViewingPreferences;
  parameters: URLSearchParams;
  onParameters: (value: URLSearchParams) => void;
  refreshAuth: () => Promise<void>;
}) {
  const [context, setContext] = useState<OverviewContext | null>(null);
  const pendingAuth = useRef<Promise<void> | null>(null);
  const primaryIdentity = useRef<string | null>(null);
  const focusedErrorGeneration = useRef(-1);
  const onUnauthorized = useCallback(() => {
    if (!pendingAuth.current)
      pendingAuth.current = Promise.resolve()
        .then(refreshAuth)
        .finally(() => {
          pendingAuth.current = null;
        });
    return pendingAuth.current;
  }, [refreshAuth]);
  const topics = useOverviewPanel(topicProvider, context, {
    workspaceId,
    onUnauthorized,
  });
  const posts = useOverviewPanel(postProvider, context, {
    workspaceId,
    onUnauthorized,
  });
  const languages = useOverviewPanel(languageProvider, context, {
    workspaceId,
    onUnauthorized,
  });
  const authors = useOverviewPanel(authorProvider, context, {
    workspaceId,
    onUnauthorized,
  });
  const filters = useOverviewFilters({
    topicSource: topics.source,
    preferences,
    parameters,
    onParameters,
    onApply: setContext,
    workspaceId,
  });
  const { invalidateContext, reportFieldError } = filters;
  const retryPostsSource = posts.retrySource;
  const retryLanguageSource = languages.retrySource;
  const retryAuthorSource = authors.retrySource;
  useLayoutEffect(() => {
    const identity = topics.source
      ? `${topics.source.meta.workspace_id}:${topics.source.meta.source_mode}`
      : null;
    const changed =
      identity &&
      primaryIdentity.current &&
      identity !== primaryIdentity.current;
    const invalidWorkspace =
      topics.state.status === 'error' &&
      topics.state.error instanceof SourceWorkspaceError;
    if (identity) primaryIdentity.current = identity;
    if (context && (changed || invalidWorkspace)) {
      invalidateContext();
      retryPostsSource();
      retryLanguageSource();
      retryAuthorSource();
    }
  }, [
    topics.source,
    topics.state,
    context,
    invalidateContext,
    retryPostsSource,
    retryLanguageSource,
    retryAuthorSource,
  ]);
  const panels = [topics, posts, languages, authors];
  const isLoadingPanels = panels.some(
    (panel) =>
      panel.state.status === 'loadingSource' ||
      panel.state.status === 'loadingData',
  );
  const latestTopicWindow = useMemo(
    () =>
      topics.source && {
        meta: topics.source.meta,
        data: {
          available: topics.source.available,
          defaults: topics.source.available
            ? topics.source.options.defaults
            : null,
        },
      },
    [topics.source],
  );
  // A fixed window follows the topic source's latest window like the other pages do.
  useFollowLatestData<OverviewSelection>({
    source: latestTopicWindow,
    draft: filters.draft,
    applied: context?.range === 'custom' ? context : null,
    isBusy: isLoadingPanels,
    fetchMeta: getTopicAnalyticsMeta,
    changeDraft: filters.changeDraft,
    apply: filters.followLatestWindow,
  });
  useMoveCurrentWindowOnNewData(filters.moveCurrentWindowToNow);
  useEffect(() => {
    if (
      context?.origin !== 'apply' ||
      focusedErrorGeneration.current === context.generation
    )
      return;
    const fields: Record<string, string> = {};
    for (const panel of [topics, posts, languages, authors]) {
      if (
        panel.state.status !== 'error' ||
        !(panel.state.error instanceof ApiError) ||
        panel.state.error.status !== 400
      )
        continue;
      for (const [name, message] of Object.entries(panel.state.error.fields)) {
        const field = overviewFieldForApiField.get(name);
        if (field) fields[field] = message;
      }
    }
    if (Object.keys(fields).length) {
      focusedErrorGeneration.current = context.generation;
      reportFieldError(
        new ApiError(
          400,
          'VALIDATION_ERROR',
          'Review the applied viewing filters.',
          fields,
        ),
      );
    }
  }, [context, topics, posts, languages, authors, reportFieldError]);
  return {
    context,
    topics,
    posts,
    languages,
    authors,
    filters,
  };
}

// "Current 24 hours" ends now, so it moves to the present whenever stored data advances.
function useMoveCurrentWindowOnNewData(moveCurrentWindowToNow: () => void) {
  const dataThrough = usePipelineStatus().status?.data_through ?? null;
  const seenDataThrough = useRef(dataThrough);
  useEffect(() => {
    const before = seenDataThrough.current;
    seenDataThrough.current = dataThrough;
    if (before !== null && dataThrough !== null && before !== dataThrough)
      moveCurrentWindowToNow();
  }, [dataThrough, moveCurrentWindowToNow]);
}

const overviewFieldForApiField = new Map([
  ['from', 'from'],
  ['to', 'to'],
  ['timezone', 'timezone'],
  ['labels', 'topics'],
  ['label', 'active_topic'],
  ['topic_id', 'active_topic'],
]);
