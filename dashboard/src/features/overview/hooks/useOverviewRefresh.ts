import { useEffect, useRef, useState } from 'react';
import type { OverviewContext, OverviewSource } from '../types/overview.types';
export function useOverviewRefresh({
  context,
  source,
  enabled,
  isRefreshing,
  hasRefreshablePanels,
  onRefresh,
}: {
  context: OverviewContext | null;
  source: OverviewSource<unknown> | null;
  enabled: boolean;
  isRefreshing: boolean;
  hasRefreshablePanels: boolean;
  onRefresh: () => void;
}) {
  const [visible, setVisible] = useState(document.visibilityState !== 'hidden');
  const schedule = useRef({ generation: -1, due: 0, fired: false });
  const canRefresh = Boolean(
    context?.range === 'last24h' &&
      context.sourceMode === 'live' &&
      source?.available &&
      source.meta.source_mode === 'live' &&
      hasRefreshablePanels,
  );
  const disabledReason = canRefresh
    ? null
    : 'Automatic refresh requires an available live source, a current 24-hour window and a healthy panel.';
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    if (!context) return;
    if (schedule.current.generation !== context.generation)
      schedule.current = {
        generation: context.generation,
        due: Date.now() + 60000,
        fired: false,
      };
    if (
      !canRefresh ||
      !enabled ||
      isRefreshing ||
      !visible ||
      schedule.current.fired
    )
      return;
    const timer = setTimeout(
      () => {
        if (schedule.current.fired) return;
        schedule.current.fired = true;
        onRefresh();
      },
      Math.max(0, schedule.current.due - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [context, canRefresh, enabled, isRefreshing, visible, onRefresh]);
  return { canRefresh, disabledReason };
}
