export type ViewingPreferences = {
  schema_version: 1;
  onboarding_status: 'completed' | 'skipped';
  goal: 'content_community' | 'research' | 'general';
  selected_analytics_topic_ids: string[];
  preferred_languages: string[];
  timezone: string;
};

export type PreferencesFormValues = {
  goal: ViewingPreferences['goal'];
  languages: string;
  timezone: string;
  selectedTopics: string[];
};
