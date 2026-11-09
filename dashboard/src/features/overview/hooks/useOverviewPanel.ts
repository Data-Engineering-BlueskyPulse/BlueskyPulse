import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../lib/http';
import type {
  OverviewContext,
  OverviewProvider,
  OverviewSource,
  PanelState,
} from '../types/overview.types';
export class SourceWorkspaceError extends Error {
  constructor() {
    super(
      'The panel source belongs to a different workspace. Retry the source.',
    );
  }
}
export function useOverviewPanel<O, R>(
  provider: OverviewProvider<O, R>,
  context: OverviewContext | null,
  {
    workspaceId,
    onUnauthorized,
  }: { workspaceId: string; onUnauthorized: () => Promise<void> },
) {
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const [dataAttempt, setDataAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    workspaceId: string;
    attempt: number;
    source: OverviewSource<O> | null;
    error: unknown;
  }>({ workspaceId, attempt: -1, source: null, error: null });
  const [result, setResult] = useState<{
    generation: number;
    attempt: number;
    source: OverviewSource<O>;
    state: PanelState<R>;
  } | null>(null);
  const errorLatch = useRef<unknown>(null);
  const lastManualGeneration = useRef(-1);
  const sourceAbort = useRef<AbortController | null>(null);
  const dataAbort = useRef<AbortController | null>(null);
  const retrySource = useCallback(() => {
    sourceAbort.current?.abort();
    dataAbort.current?.abort();
    errorLatch.current = null;
    setSourceAttempt((value) => value + 1);
  }, []);
  const retryData = useCallback(() => {
    dataAbort.current?.abort();
    errorLatch.current = null;
    setDataAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    sourceAbort.current = controller;
    dataAbort.current?.abort();
    errorLatch.current = null;
    setResult(null);
    void provider
      .loadSource(controller.signal)
      .then((source) => {
        if (controller.signal.aborted) return;
        if (source.meta.workspace_id !== workspaceId)
          throw new SourceWorkspaceError();
        setLoaded({ workspaceId, attempt: sourceAttempt, source, error: null });
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        setLoaded({ workspaceId, attempt: sourceAttempt, source: null, error });
        if (error instanceof ApiError && error.status === 401)
          await onUnauthorized();
      });
    return () => controller.abort();
  }, [provider, workspaceId, sourceAttempt, onUnauthorized]);
  const current =
    loaded.workspaceId === workspaceId && loaded.attempt === sourceAttempt;
  const source = current ? loaded.source : null;
  const sourceError = current ? loaded.error : null;
  useEffect(() => {
    if (!context || lastManualGeneration.current === context.generation) return;
    lastManualGeneration.current = context.generation;
    if (context.origin === 'apply' || context.origin === 'history') {
      errorLatch.current = null;
      if (sourceError) retrySource();
    }
  }, [context, sourceError, retrySource]);
  let unsupported: string | null = null;
  if (source?.available && context) {
    if (source.meta.source_mode !== context.sourceMode)
      unsupported =
        'The panel source mode changed. Reload the viewing context.';
    else if (
      source.bounds &&
      (Date.parse(context.from) < Date.parse(source.bounds.from) ||
        Date.parse(context.to) > Date.parse(source.bounds.to))
    )
      unsupported =
        'This window is outside the panel source bounds. Choose a compatible window.';
    else unsupported = provider.unsupported(context, source.options);
  }
  useEffect(() => {
    dataAbort.current?.abort();
    if (!source?.available || !context || unsupported) return;
    if (context.origin === 'refresh' && errorLatch.current) return;
    const controller = new AbortController();
    dataAbort.current = controller;
    setResult({
      generation: context.generation,
      attempt: dataAttempt,
      source,
      state: { status: 'loadingData' },
    });
    void provider
      .loadData(context, source, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted)
          setResult({
            generation: context.generation,
            attempt: dataAttempt,
            source,
            state: { status: 'ready', response },
          });
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        errorLatch.current = error;
        setResult({
          generation: context.generation,
          attempt: dataAttempt,
          source,
          state: { status: 'error', error, stage: 'data' },
        });
        if (error instanceof ApiError && error.status === 401)
          await onUnauthorized();
      });
    return () => controller.abort();
  }, [provider, source, context, unsupported, dataAttempt, onUnauthorized]);
  let state: PanelState<R>;
  if (!current) state = { status: 'loadingSource' };
  else if (sourceError)
    state = { status: 'error', error: sourceError, stage: 'source' };
  else if (!source) state = { status: 'loadingSource' };
  else if (!source.available)
    state = { status: 'unavailable', reason: source.reason };
  else if (!context) state = { status: 'waitingForContext' };
  else if (source.meta.source_mode !== context.sourceMode)
    state = {
      status: 'error',
      stage: 'source',
      error: new Error(
        'The panel source mode does not match the applied context. Retry the source.',
      ),
    };
  else if (unsupported)
    state = { status: 'unsupportedSelection', reason: unsupported };
  else if (context.origin === 'refresh' && errorLatch.current)
    state = { status: 'error', error: errorLatch.current, stage: 'data' };
  else if (
    result &&
    result.generation === context.generation &&
    result.attempt === dataAttempt &&
    result.source === source
  )
    state = result.state;
  else state = { status: 'loadingData' };
  return {
    source,
    state,
    retrySource,
    retryData,
    retry:
      (state.status === 'error' && state.stage === 'source') ||
      state.status === 'unavailable'
        ? retrySource
        : retryData,
    hasRefreshableData: Boolean(
      source?.available &&
        context &&
        source.meta.source_mode === 'live' &&
        !unsupported &&
        !sourceError &&
        !errorLatch.current,
    ),
  };
}
