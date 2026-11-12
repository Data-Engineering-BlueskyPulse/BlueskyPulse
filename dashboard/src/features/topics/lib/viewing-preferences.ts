import type {
  TopicLabel,
  TopicActivityQuery,
} from '../types/topic-activity.types';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import { availableTopicIds } from '../../preferences/lib/topic-selection';

export function applyViewingPreferences(
  query: TopicActivityQuery,
  catalogue: TopicLabel[],
  preferences: ViewingPreferences | null,
) {
  if (!preferences) return query;
  const selectedTopics =
    query.kind === 'topic'
      ? availableTopicIds(preferences.selected_analytics_topic_ids, catalogue)
      : [];
  return {
    ...query,
    timezone: normalizeTimezone(preferences.timezone) ?? query.timezone,
    labels: selectedTopics.length ? selectedTopics : query.labels,
  };
}
