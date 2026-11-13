import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useToast } from '../../../components/shared/toast-context';
import { ApiError } from '../../../lib/http';
import { getPipelineStatus } from '../api/pipeline.api';
import { isBad, rank, stateLabel } from '../lib/states';
import type { PipelineStatus } from '../types/pipeline.types';
import { PipelineStatusContext } from '../hooks/pipeline-context';

const POLL_MS = 30000;

// One poll for the whole app, paused while the tab is hidden. Toasts report a change for the
// worse and the way back to healthy, never the first reading.
export function PipelineStatusProvider({
  children,
  enabled,
  pollMs = POLL_MS,
}: {
  children: ReactNode;
  enabled: boolean;
  pollMs?: number;
}) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [status, setStatus] = useState<PipelineStatus | null>(null);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const previous = useRef<PipelineStatus | null>(null);
  const healthyPolls = useRef(0);
  const recoveryPending = useRef(false);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let stopped = false;
    const announce = (next: PipelineStatus) => {
      const before = previous.current;
      previous.current = next;
      if (!before) return;
      if (isBad(next.overall)) {
        healthyPolls.current = 0;
        recoveryPending.current = true;
      } else if (next.overall === 'healthy') healthyPolls.current += 1;
      else {
        healthyPolls.current = 0;
        recoveryPending.current = false;
      }
      if (isBad(next.overall) && rank(next.overall) > rank(before.overall)) {
        const worst = next.components.find(
          (part) => part.status === next.overall,
        );
        toastRef.current.error(
          `Pipeline ${stateLabel[next.overall].toLowerCase()}${worst ? `: ${worst.message}` : '.'}`,
        );
      } else if (
        next.overall === 'healthy' &&
        recoveryPending.current &&
        healthyPolls.current >= 2
      ) {
        toastRef.current.success('The pipeline is healthy again.');
        recoveryPending.current = false;
      }
    };
    const poll = async () => {
      clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      try {
        const next = await getPipelineStatus(controller.signal);
        if (stopped || controller.signal.aborted) return;
        setStatus(next);
        setError(undefined);
        announce(next);
      } catch (failure) {
        if (stopped || controller.signal.aborted) return;
        // A failed request says nothing about the pipeline, so keep the last answer.
        if (!(failure instanceof ApiError && failure.status === 401))
          setError(failure);
      }
      if (!stopped && document.visibilityState !== 'hidden')
        timer = setTimeout(() => void poll(), pollMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clearTimeout(timer);
      else void poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, pollMs, attempt]);

  const value = useMemo(
    () => ({ status, error, refresh }),
    [status, error, refresh],
  );
  return (
    <PipelineStatusContext.Provider value={value}>
      {children}
    </PipelineStatusContext.Provider>
  );
}
