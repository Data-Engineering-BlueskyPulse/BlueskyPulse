import type {
  HourCatalogue,
  Scope,
  ScopeKind,
} from '../types/activity-hours.types';
export function scopeLabels(catalogue: HourCatalogue, kind: ScopeKind) {
  return kind === 'topic'
    ? catalogue.topics
    : kind === 'language'
      ? catalogue.languages
      : kind === 'hashtag'
        ? catalogue.hashtags
        : [];
}
export function createScope(kind: ScopeKind, value: string): Scope {
  return kind === 'all' ? { kind, value: null } : { kind, value };
}
export function parseActivityScope(
  parameters: URLSearchParams,
  catalogue: HourCatalogue,
  selectedTopics: readonly string[],
): Scope {
  const invalid = () =>
    new Error(
      'The selected activity scope is unavailable. Choose a valid scope.',
    );
  for (const key of parameters.keys())
    if (!['kind', 'value'].includes(key) || parameters.getAll(key).length !== 1)
      throw invalid();
  if (!parameters.size) {
    const topics = selectedTopics.filter((id) =>
      catalogue.topics.some((topic) => topic.id === id),
    );
    return topics.length === 1
      ? { kind: 'topic', value: topics[0] }
      : { kind: 'all', value: null };
  }
  const kind = parameters.get('kind');
  if (!kind || !['all', 'language', 'hashtag', 'topic'].includes(kind))
    throw invalid();
  if (kind === 'all') {
    if (parameters.has('value')) throw invalid();
    return { kind: 'all', value: null };
  }
  const value = parameters.get('value');
  if (
    !value ||
    !scopeLabels(catalogue, kind as ScopeKind).some(
      (label) => label.id === value,
    )
  )
    throw invalid();
  return { kind: kind as Exclude<ScopeKind, 'all'>, value };
}
export function scopeParameters(scope: Scope) {
  const values = new URLSearchParams({ kind: scope.kind });
  if (scope.kind !== 'all') values.set('value', scope.value);
  return values;
}
