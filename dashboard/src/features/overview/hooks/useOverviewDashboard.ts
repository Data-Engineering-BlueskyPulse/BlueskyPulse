import {
  useCallback,
  useEffect,
  useLayoutEffect,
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
import type { OverviewContext } from '../types/overview.types';
import { SourceWorkspaceError, useOverviewPanel } from './useOverviewPanel';
import { useOverviewFilters } from './useOverviewFilters';
import { useOverviewRefresh } from './useOverviewRefresh';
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
  const [refreshEnabled, setRefreshEnabled] = useState(false);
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
      setRefreshEnabled(false);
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
  const isRefreshing = panels.some(
    (panel) =>
      panel.state.status === 'loadingSource' ||
      panel.state.status === 'loadingData',
  );
  const hasRefreshablePanels = panels.some((panel) => panel.hasRefreshableData);
  const refresh = useOverviewRefresh({
    context,
    source: topics.source,
    enabled: refreshEnabled,
    isRefreshing,
    hasRefreshablePanels,
    onRefresh: filters.refresh,
  });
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
    refresh,
    refreshEnabled,
    setRefreshEnabled,
    isRefreshing,
  };
}

const overviewFieldForApiField = new Map([
  ['from', 'from'],
  ['to', 'to'],
  ['timezone', 'timezone'],
  ['labels', 'topics'],
  ['label', 'active_topic'],
  ['topic_id', 'active_topic'],
]);
