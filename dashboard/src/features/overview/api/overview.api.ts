import type { Envelope } from '../../../types/analytics.types';
import * as topics from '../../topics/api/topic-activity.api';
import * as posts from '../../posts/api/top-posts.api';
import * as languages from '../../languages/api/language-analytics.api';
import * as authors from '../../authors/api/author-analytics.api';
import type { PostRanking } from '../../posts/types/top-posts.types';
import type { LanguageComparison } from '../../languages/types/language-analytics.types';
import type { AuthorRanking } from '../../authors/types/author-analytics.types';
import type {
  OverviewProvider,
  OverviewSource,
  TopicOptions,
  PostsOptions,
  LanguageOptions,
  AuthorOptions,
  TopicSummary,
} from '../types/overview.types';
import { selectOverviewLanguages } from '../lib/overview-selection';
function unavailable(
  response: Envelope<{
    reason: string | null;
    fixture_bounds: { from: string; to: string } | null;
  }>,
): OverviewSource<never> {
  return {
    available: false,
    options: null,
    reason: response.data.reason ?? 'The panel source is unavailable.',
    meta: response.meta,
    bounds: response.data.fixture_bounds,
  };
}
function available<O>(
  response: Envelope<{ fixture_bounds: { from: string; to: string } | null }>,
  options: O,
): OverviewSource<O> {
  return {
    available: true,
    options,
    reason: null,
    meta: response.meta,
    bounds: response.data.fixture_bounds,
  };
}
function unsupportedTopic(
  activeTopic: string,
  options: { topics: { id: string }[] },
) {
  return options.topics.some((topic) => topic.id === activeTopic)
    ? null
    : 'The active topic is not supported by this panel. Choose another topic.';
}
export const topicProvider: OverviewProvider<TopicOptions, TopicSummary> = {
  id: 'topics',
  async loadSource(signal) {
    const response = await topics.getTopicAnalyticsMeta(signal);
    if (
      !response.data.available ||
      !response.data.capabilities.post_volume ||
      !response.data.defaults
    )
      return unavailable(response);
    const catalogue = await topics.getTopicLabels('topic', signal);
    return available(response, {
      defaults: response.data.defaults,
      labels: catalogue.data.labels,
    });
  },
  unsupported(context, options) {
    return context.topics.every((id) =>
      options.labels.some((label) => label.id === id),
    )
      ? null
      : 'One selected topic is not supported by this panel.';
  },
  loadData(context, _source, signal) {
    return topics.getPostVolumeSeries(
      {
        kind: 'topic',
        labels: [...context.topics],
        from: context.from,
        to: context.to,
        timezone: context.timezone,
        bucket: 'hour',
        top_n: 5,
      },
      signal,
    );
  },
};
export const postProvider: OverviewProvider<PostsOptions, PostRanking> = {
  id: 'posts',
  async loadSource(signal) {
    const response = await posts.getTopPostsMeta(signal);
    if (
      !response.data.available ||
      !response.data.capabilities.top_posts ||
      !response.data.defaults
    )
      return unavailable(response);
    const catalogue = await posts.getPostCatalogue(signal);
    return available(response, {
      topics: catalogue.data.topics,
      canReadEvidence: response.data.capabilities.evidence,
    });
  },
  unsupported(context, options) {
    return unsupportedTopic(context.activeTopic, options);
  },
  loadData(context, _source, signal) {
    return posts.getPostRanking(
      {
        from: context.from,
        to: context.to,
        timezone: context.timezone,
        scope: 'topic',
        label: context.activeTopic,
        top_n: 5,
        weights: { like: 1, repost: 1, reply: 1, quote: 1 },
      },
      signal,
    );
  },
};
export const languageProvider: OverviewProvider<
  LanguageOptions,
  LanguageComparison
> = {
  id: 'languages',
  async loadSource(signal) {
    const response = await languages.getLanguageMeta(signal);
    if (
      !response.data.available ||
      !response.data.capabilities.comparison ||
      !response.data.defaults
    )
      return unavailable(response);
    const catalogue = await languages.getLanguageCatalogue(signal);
    return available(response, {
      topics: catalogue.data.topics,
      languages: catalogue.data.languages,
      defaultLangs: response.data.defaults.langs,
    });
  },
  unsupported(context, options) {
    return (
      unsupportedTopic(context.activeTopic, options) ??
      (options.languages.length ? null : 'No language groups are available.')
    );
  },
  loadData(context, source, signal) {
    const selection = selectOverviewLanguages(
      context.preferredLanguages,
      source.options.languages,
      source.options.defaultLangs,
    );
    const query = {
      scope: 'topic' as const,
      label: context.activeTopic,
      from: context.from,
      to: context.to,
      timezone: context.timezone,
      langs: [...selection.langs],
    };
    return languages.getLanguageComparison(query, signal);
  },
};
export const authorProvider: OverviewProvider<AuthorOptions, AuthorRanking> = {
  id: 'authors',
  async loadSource(signal) {
    const response = await authors.getAuthorMeta(signal);
    if (
      !response.data.available ||
      !response.data.capabilities.ranking ||
      !response.data.defaults
    )
      return unavailable(response);
    const catalogue = await authors.getAuthorCatalogue(signal);
    return available(response, {
      topics: catalogue.data.topics,
    });
  },
  unsupported(context, options) {
    return unsupportedTopic(context.activeTopic, options);
  },
  loadData(context, _source, signal) {
    return authors.getAuthorRanking(
      {
        topic_id: context.activeTopic,
        from: context.from,
        to: context.to,
        timezone: context.timezone,
        metric: 'interaction_count',
        top_n: 5,
      },
      signal,
    );
  },
};
