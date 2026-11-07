import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import {
  getTopicLabels,
  getTopicAnalyticsMeta,
} from '../../topics/api/topic-activity.api';
import type { TopicLabel } from '../../topics/types/topic-activity.types';
import { ApiError } from '../../../lib/http';

export type TopicCatalogue = {
  status: 'loading' | 'available' | 'unavailable' | 'forbidden' | 'failed';
  labels: TopicLabel[];
  error?: unknown;
  isDemo?: boolean;
};

export function useTopicCatalogue(permissions: string[]) {
  const { refresh } = useAuth();
  const canReadAnalytics = permissions.includes('analytics.read');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<TopicCatalogue>({
    status: 'loading',
    labels: [],
  });

  useEffect(() => {
    const controller = new AbortController();
    async function loadCatalogue() {
      if (!canReadAnalytics) {
        setState({ status: 'forbidden', labels: [] });
        return;
      }
      setState({ status: 'loading', labels: [] });
      try {
        const source = await getTopicAnalyticsMeta(controller.signal);
        if (controller.signal.aborted) return;
        if (!source.data.available || !source.data.capabilities.post_volume) {
          setState({ status: 'unavailable', labels: [] });
          return;
        }
        const catalogue = await getTopicLabels('topic', controller.signal);
        if (!controller.signal.aborted)
          setState({
            status: 'available',
            labels: catalogue.data.labels,
            isDemo: source.meta.source_mode === 'fixture',
          });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({ status: 'failed', labels: [], error });
        if (error instanceof ApiError && error.status === 401) await refresh();
      }
    }
    void loadCatalogue();
    return () => controller.abort();
  }, [canReadAnalytics, attempt, refresh]);

  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
