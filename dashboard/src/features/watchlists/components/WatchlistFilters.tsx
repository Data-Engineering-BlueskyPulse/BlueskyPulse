import type {
  Watchlist,
  WatchlistQuery,
} from '../types/watchlist-analytics.types';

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
          <select
            value={value.watchlistId}
            onChange={(event) => onSelect(event.target.value)}
          >
            <option value="" disabled>
              Select watchlist
            </option>
            {catalogue.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Time range
          <select
            value=""
            onChange={(event) =>
              onChange({
                ...value,
                to: end,
                from: new Date(
                  Date.parse(end) - Number(event.target.value) * 3600000,
                ).toISOString(),
              })
            }
          >
            <option value="" disabled>
              Custom / quick select
            </option>
            <option value="1">1 hour</option>
            <option value="24">24 hours</option>
            <option value="168">7 days</option>
          </select>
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
          <select
            value={value.bucket}
            onChange={(event) =>
              onChange({
                ...value,
                bucket: event.target.value as WatchlistQuery['bucket'],
              })
            }
          >
            <option value="hour">1 hour</option>
            <option value="minute">1 minute</option>
          </select>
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
