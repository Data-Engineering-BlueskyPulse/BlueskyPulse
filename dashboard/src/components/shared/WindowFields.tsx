import { Select } from './Select';
import type { FieldErrors } from './useFieldErrors';

type TimeWindow = { from: string; to: string };
type DisplayWindow = TimeWindow & { timezone: string };

const quickRanges = [
  { value: '', label: 'Custom / quick select', disabled: true },
  { value: '1', label: '1 hour' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];
const windowLabels = {
  from: 'From (UTC)',
  to: 'To (UTC, exclusive)',
  timezone: 'Display timezone',
};

// Picks a window of the chosen length that ends at `end`; it never keeps a selected value.
export function QuickRangeSelect<W extends TimeWindow>({
  value,
  end,
  onChange,
  ...selectProps
}: {
  value: W;
  end: string;
  onChange: (value: W) => void;
  name?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  return (
    <Select
      {...selectProps}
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
  );
}

// Time range, From, To and Display timezone fields of a validated filter form.
export function WindowFields<W extends DisplayWindow>({
  value,
  end,
  fields,
  onChange,
}: {
  value: W;
  end: string;
  fields: FieldErrors;
  onChange: (value: W) => void;
}) {
  return (
    <>
      <div className="post-filter-field min-w-0">
        <label>
          Time range
          <QuickRangeSelect
            {...fields.describe('time_range')}
            name="time_range"
            value={value}
            end={end}
            onChange={onChange}
          />
        </label>
        {fields.message('time_range')}
      </div>
      {(['from', 'to', 'timezone'] as const).map((field) => (
        <div className="post-filter-field min-w-0" key={field}>
          <label>
            {windowLabels[field]}
            <input
              {...fields.describe(field)}
              required
              name={field}
              value={value[field]}
              onChange={(event) =>
                onChange({ ...value, [field]: event.target.value })
              }
            />
          </label>
          {fields.message(field)}
        </div>
      ))}
    </>
  );
}
