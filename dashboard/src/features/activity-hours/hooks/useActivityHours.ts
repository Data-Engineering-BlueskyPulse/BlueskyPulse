import { useCallback } from 'react';
import {
  useAnalyticsQuery,
  type AnalyticsDefinition,
  type SelectQuery,
} from '../../analytics/hooks/useAnalyticsQuery';
import { useViewingPreferences } from '../../preferences/hooks/preferences-context';
import type { Envelope } from '../../../types/analytics.types';
import * as api from '../api/activity-hours.api';
import { parseActivityScope } from '../lib/activity-hours-route';
import type {
  HourCatalogue,
  HourQuery,
  HourResult,
  HourSource,
} from '../types/activity-hours.types';

const FALLBACK_TIMEZONE = 'Asia/Ho_Chi_Minh';

const activityHours: AnalyticsDefinition<
  HourSource,
  HourCatalogue,
  HourQuery,
  HourResult
> = {
  fetchMeta: api.getActivityHourMeta,
  isQueryable: (source) => source.available && source.capabilities.heatmap,
  fetchCatalogue: async (meta, signal) => {
    const list = await api.getActivityHourCatalogue(signal);
    if (!isSameSource(list, meta))
      throw new Error(
        'The activity catalogue must match the current source. Retry the request.',
      );
    return list.data;
  },
  fetchResult: api.getActivityHeatmap,
  defaultQuery: ({ source, defaults, preferences }) => {
    const preferred = preferences?.timezone;
    if (!preferred) return defaults;
    return {
      ...defaults,
      timezone: source.supported_timezones.includes(preferred)
        ? preferred
        : FALLBACK_TIMEZONE,
    };
  },
};

export function useActivityHours(parameters: URLSearchParams) {
  const selectionKey = parameters.toString();
  const selectScope = useCallback<
    SelectQuery<HourSource, HourCatalogue, HourQuery>
  >(
    (base, { catalogue, preferences }) => ({
      ...base,
      ...parseActivityScope(
        new URLSearchParams(selectionKey),
        catalogue,
        preferences?.selected_analytics_topic_ids ?? [],
      ),
    }),
    [selectionKey],
  );
  const model = useAnalyticsQuery(activityHours, selectScope);
  const preferred = useViewingPreferences()?.preferences?.timezone;
  const isPreferredUnsupported =
    model.isSelectionValid &&
    !!preferred &&
    !model.source?.data.supported_timezones.includes(preferred);
  return {
    ...model,
    timezoneNotice: isPreferredUnsupported
      ? `Your saved timezone is not supported for hourly grouping. Using ${FALLBACK_TIMEZONE}; your preferences are unchanged.`
      : '',
  };
}

function isSameSource(list: Envelope<unknown>, meta: Envelope<unknown>) {
  return (
    list.meta.workspace_id === meta.meta.workspace_id &&
    list.meta.fixture_id === meta.meta.fixture_id &&
    list.meta.source_mode === meta.meta.source_mode
  );
}
