import { Select } from '../../../components/shared/Select';
import type {
  Watchlist,
  WatchlistQuery,
} from '../types/watchlist-analytics.types';
const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];
const bucketOptions = [
  { value: 'hour', label: '1 hour' },
  { value: 'minute', label: '1 minute' },
];

export function WatchlistFilters({
  value,
  catalogue,
  end,
  isLoading,
  onChange,
  onSelect,
  onApply,
}: {
  value: WatchlistQuery;
  catalogue: Watchlist[];
  end: string;
  isLoading: boolean;
  onChange: (query: WatchlistQuery) => void;
  onSelect: (id: string) => void;
  onApply: () => void;
}) {
  return (
    <form
      className="post-volume-filters"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <p className="empty-note">
        Time and timezone edits take effect after Apply. Changing watchlist
        keeps the currently applied window.
      </p>
      <fieldset>
        <label>
          Watchlist
          <Select
            value={value.watchlistId}
            onChange={onSelect}
            options={[
              { value: '', label: 'Select watchlist', disabled: true },
              ...catalogue.map((item) => ({
                value: item.id,
                label: item.name,
              })),
            ]}
          />
        </label>
        <label>
          Time range
          <Select
            value=""
            onChange={(hours) =>
              onChange({
                ...value,
                to: end,
                from: new Date(
                  Date.parse(end) - Number(hours) * 3600000,
                ).toISOString(),
              })
            }
            options={quickRanges}
          />
        </label>
        <label>
          From (UTC)
          <input
            required
            value={value.from}
            onChange={(event) =>
              onChange({ ...value, from: event.target.value })
            }
          />
        </label>
        <label>
          To (UTC, exclusive)
          <input
            required
            value={value.to}
            onChange={(event) => onChange({ ...value, to: event.target.value })}
          />
        </label>
        <label>
          Bucket
          <Select
            value={value.bucket}
            onChange={(bucket) =>
              onChange({ ...value, bucket: bucket as WatchlistQuery['bucket'] })
            }
            options={bucketOptions}
          />
        </label>
        <label>
          Display timezone
          <input
            required
            value={value.timezone}
            onChange={(event) =>
              onChange({ ...value, timezone: event.target.value })
            }
          />
        </label>
        <button
          className="button primary"
          disabled={isLoading || !value.watchlistId}
        >
          Apply filters
        </button>
      </fieldset>
    </form>
  );
}
