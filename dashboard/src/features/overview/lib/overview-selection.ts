import { ApiError } from '../../../lib/http';
import { normalizeTimezone } from '../../preferences/lib/timezone';
import type { ViewingPreferences } from '../../preferences/types/preferences.types';
import type { OverviewSelection, TopicOptions } from '../types/overview.types';
const allowed = new Set([
  'topics',
  'active_topic',
  'from',
  'to',
  'timezone',
  'range',
]);
const invalid = (field: string, message: string): never => {
  throw new ApiError(400, 'VALIDATION_ERROR', message, { [field]: message });
};
export function resolveOverviewWindow(
  range: OverviewSelection['range'],
  from: string,
  to: string,
  now: Date,
) {
  if (range === 'last24h') {
    const end = Math.floor(now.getTime() / 60000) * 60000;
    return {
      from: new Date(end - 86400000).toISOString(),
      to: new Date(end).toISOString(),
    };
  }
  const pattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:\.0{1,6})?Z$/;
  for (const [field, value] of Object.entries({ from, to }))
    if (!pattern.test(value) || !Number.isFinite(Date.parse(value)))
      invalid(field, 'Use a minute-aligned UTC timestamp ending in Z.');
  const duration = Date.parse(to) - Date.parse(from);
  if (duration <= 0 || duration > 604800000)
    invalid('to', 'Choose a positive window no longer than 7 days.');
  return { from, to };
}
export function parseOverviewSelection(
  parameters: URLSearchParams,
  preferences: ViewingPreferences,
  source: TopicOptions,
  now: Date,
): { selection: OverviewSelection; notices: string[] } {
  for (const key of parameters.keys())
    if (
      !allowed.has(key) ||
      (key !== 'topics' && parameters.getAll(key).length !== 1)
    )
      invalid(key, 'Choose one supported value for each viewing filter.');
  for (const [key, value] of parameters)
    if (!value.trim()) invalid(key, 'Viewing filters cannot be blank.');
  const available = new Set(source.labels.map((label) => label.id));
  const saved = preferences.selected_analytics_topic_ids.filter((id) =>
    available.has(id),
  );
  const defaults = source.defaults.labels.filter((id) => available.has(id));
  const notices: string[] = [];
  if (saved.length !== preferences.selected_analytics_topic_ids.length)
    notices.push(
      'Some saved topics are unavailable. Your preferences are unchanged.',
    );
  const topics = parameters.has('topics')
    ? parameters.getAll('topics')
    : saved.length
      ? saved
      : defaults.length
        ? defaults
        : source.labels.slice(0, 1).map((label) => label.id);
  if (
    topics.length < 1 ||
    topics.length > 5 ||
    new Set(topics).size !== topics.length ||
    topics.some((id) => !available.has(id))
  )
    invalid('topics', 'Choose one to five available topics.');
  const activeTopic = parameters.get('active_topic') ?? topics[0];
  if (!topics.includes(activeTopic))
    invalid('active_topic', 'Choose an active topic from the selected topics.');
  const timezone = normalizeTimezone(
    parameters.get('timezone') ??
      preferences.timezone ??
      source.defaults.timezone,
  );
  if (!timezone)
    invalid('timezone', 'Choose a supported IANA timezone such as UTC.');
  const requestedRange = parameters.get('range') ?? 'custom';
  if (requestedRange !== 'custom' && requestedRange !== 'last24h')
    invalid('range', 'Choose a custom window or the last 24 hours.');
  const range = requestedRange as OverviewSelection['range'];
  const hasTime = parameters.has('from') || parameters.has('to');
  if (range === 'last24h' && hasTime)
    invalid('range', 'The current window cannot include fixed timestamps.');
  if (
    range === 'custom' &&
    (hasTime || parameters.has('range')) &&
    (!parameters.has('from') || !parameters.has('to'))
  )
    invalid('from', 'Provide both custom window bounds.');
  const window = resolveOverviewWindow(
    range,
    parameters.get('from') ?? source.defaults.from,
    parameters.get('to') ?? source.defaults.to,
    now,
  );
  return {
    selection: {
      topics: [...topics],
      activeTopic,
      ...window,
      timezone: timezone!,
      range,
    },
    notices,
  };
}
export function serializeOverviewSelection(selection: OverviewSelection) {
  const values = new URLSearchParams();
  selection.topics.forEach((topic) => values.append('topics', topic));
  values.set('active_topic', selection.activeTopic);
  values.set('range', selection.range);
  values.set('timezone', selection.timezone);
  if (selection.range === 'custom') {
    values.set('from', selection.from);
    values.set('to', selection.to);
  }
  return values;
}
export function selectOverviewLanguages(
  preferred: readonly string[],
  catalogue: readonly { code: string }[],
  defaults: readonly string[],
) {
  const supported = new Set(catalogue.map((language) => language.code));
  const saved = [...new Set(preferred)].filter((code) => supported.has(code));
  const fallback = defaults.filter((code) => supported.has(code));
  const base = saved.length
    ? saved
    : fallback.length
      ? fallback
      : catalogue.slice(0, 1).map((language) => language.code);
  const hasUnknown = supported.has('unknown');
  const langs = base
    .filter((code) => code !== 'unknown')
    .slice(0, hasUnknown ? 4 : 5);
  if (hasUnknown) langs.push('unknown');
  return {
    langs,
    notice: preferred.some(
      (code) => !supported.has(code) || !langs.includes(code),
    )
      ? 'Showing up to five supported language groups, including Unknown. Your preferences are unchanged.'
      : null,
  };
}
