import type { Envelope, Meta } from '../../../types/analytics.types';
import type {
  TopicActivityQuery,
  TopicLabel,
  PostVolumeSeries,
} from '../../topics/types/topic-activity.types';
export type OverviewSelection = {
  topics: string[];
  activeTopic: string;
  from: string;
  to: string;
  timezone: string;
  range: 'custom' | 'last24h';
};
export type OverviewContext = OverviewSelection & {
  generation: number;
  origin: 'initial' | 'apply' | 'history' | 'refresh';
  workspaceId: string;
  sourceMode: 'fixture' | 'live';
  preferredLanguages: readonly string[];
};
export type OverviewSource<Options> = {
  meta: Meta;
  bounds: { from: string; to: string } | null;
} & (
  | { available: true; options: Options; reason: null }
  | { available: false; options: null; reason: string }
);
export type PanelState<Result> =
  | { status: 'idle' | 'loadingSource' | 'waitingForContext' | 'loadingData' }
  | { status: 'unavailable' | 'unsupportedSelection'; reason: string }
  | { status: 'error'; error: unknown; stage: 'source' | 'data' }
  | { status: 'ready'; response: Envelope<Result> };
export type OverviewProvider<Options, Result> = {
  id: string;
  loadSource: (signal: AbortSignal) => Promise<OverviewSource<Options>>;
  unsupported: (context: OverviewContext, options: Options) => string | null;
  loadData: (
    context: OverviewContext,
    source: OverviewSource<Options> & { available: true },
    signal: AbortSignal,
  ) => Promise<Envelope<Result>>;
};
export type TopicOptions = {
  defaults: TopicActivityQuery;
  labels: TopicLabel[];
};
export type PostsOptions = { topics: TopicLabel[]; canReadEvidence: boolean };
export type LanguageOptions = {
  topics: TopicLabel[];
  languages: { code: string; name: string }[];
  defaultLangs: string[];
};
export type AuthorOptions = { topics: TopicLabel[] };
export type TopicSummary = { series: PostVolumeSeries[] };
