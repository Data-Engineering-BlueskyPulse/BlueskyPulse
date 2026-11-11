import { createContext, useContext } from 'react';
import type { PipelineStatus } from '../types/pipeline.types';

export type PipelineStatusValue = {
  status: PipelineStatus | null;
  // The last request failed; `status` still holds the previous answer, if any.
  error: unknown;
  refresh: () => void;
};

// Without a provider there is simply no status, so pages stay renderable alone.
export const PipelineStatusContext = createContext<PipelineStatusValue>({
  status: null,
  error: undefined,
  refresh: () => {},
});
export const usePipelineStatus = () => useContext(PipelineStatusContext);
