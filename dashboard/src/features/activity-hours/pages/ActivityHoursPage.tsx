import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { useActivityHours } from '../hooks/useActivityHours';
import { scopeParameters } from '../lib/activity-hours-route';
import { ActivityHourFilters } from '../components/ActivityHourFilters';
import { ActivityHeatmap } from '../components/ActivityHeatmap';
import { ActivityHoursTable } from '../components/ActivityHoursTable';
import { ActivityHourDialog } from '../components/ActivityHourDialog';
import { hourMetrics, type HourCell } from '../types/activity-hours.types';
export function ActivityHoursPage() {
  const { state } = useAuth();
  const key =
    state.status === 'authenticated'
      ? `${state.session.user.id}:${state.workspace?.id}`
      : state.status;
  return <ActivityHoursContent key={key} />;
}
function ActivityHoursContent() {
  const [parameters, setParameters] = useSearchParams();
  const model = useActivityHours(parameters);
  const [selected, setSelected] = useState<HourCell | null>(null);
  const selectionKey = parameters.toString();
  useEffect(() => setSelected(null), [model.applied, selectionKey]);
  const hasSource =
    model.source?.data.available && model.source.data.capabilities.heatmap;
  function apply() {
    setSelected(null);
    if (model.draft && model.isSelectionValid) void model.apply(model.draft);
  }
  return (
    <section className="activity-hours-page min-w-0">
      <header className="page-heading">
        <h1>Activity hours</h1>
        <p>
          Explore recurring activity in the hours with verified complete
          observations.
        </p>
      </header>
      {model.source?.meta.source_mode === 'fixture' && (
        <p className="demo-data-notice">Demo data · Activity hours</p>
      )}
      <FormFeedback error={model.error} />
      {Boolean(model.error) && (
        <button
          className="button"
          onClick={() =>
            hasSource && model.isSelectionValid && model.draft
              ? apply()
              : void model.reloadSource()
          }
        >
          Retry activity hours
        </button>
      )}
      {model.source && !hasSource && (
        <section className="analytics-panel">
          <h2>Activity coverage source is not connected</h2>
          <p>
            Rankings require trusted tracking and collection coverage. Missing
            data is not zero activity.
          </p>
        </section>
      )}
      {model.timezoneNotice && <p role="status">{model.timezoneNotice}</p>}
      {hasSource && model.catalogue && model.source?.data.defaults && (
        <ActivityHourFilters
          value={model.draft ?? model.source.data.defaults}
          catalogue={model.catalogue}
          zones={model.source.data.supported_timezones}
          error={model.error}
          valid={model.isSelectionValid}
          onChange={model.changeDraft}
          onScope={(scope) => {
            setSelected(null);
            model.clearResults();
            setParameters(scopeParameters(scope));
          }}
          onApply={apply}
        />
      )}
      {model.isLoading && <p role="status">Loading activity hours…</p>}
      {model.result && model.applied && (
        <>
          <section className="hours-summary wrap-anywhere">
            <h2>Observed coverage</h2>
            <p>
              {model.result.data.coverage.covered_hours} complete hours of{' '}
              {model.result.data.coverage.requested_hours} requested.{' '}
              {model.result.data.coverage.partial_hours} partial;{' '}
              {model.result.data.coverage.unknown_hours} unknown;{' '}
              {model.result.data.coverage.outside_tracking_hours} outside
              tracking.
            </p>
            <p>
              Scope: {model.applied.kind}
              {model.applied.value ? `: ${model.applied.value}` : ''}. [
              {model.applied.from}, {model.applied.to}) UTC. Display timezone:{' '}
              {model.applied.timezone}.
            </p>
            <p>
              {hourMetrics[model.applied.metric]} per complete occurrence.
              Self-engagement is included. Rankings describe observed activity;
              they do not predict the best time to publish.
            </p>
            {!model.result.data.ranking_available && (
              <p role="status">
                {model.result.data.reason === 'COVERAGE_UNKNOWN'
                  ? 'Coverage is unknown.'
                  : 'At least 168 complete hours are required for ranking.'}{' '}
                Averages are unavailable; complete totals can still be
                inspected.
              </p>
            )}
          </section>
          <ActivityHeatmap
            cells={model.result.data.cells}
            metric={model.applied.metric}
            onSelect={setSelected}
          />
          <ActivityHoursTable
            title="Top observed slots"
            cells={model.result.data.top}
            onSelect={setSelected}
          />
          <details className="hours-raw-table">
            <summary>Inspect all 168 activity cells</summary>
            <ActivityHoursTable
              title="Activity cells"
              cells={model.result.data.cells}
              onSelect={setSelected}
            />
          </details>
        </>
      )}
      {selected && model.applied && model.result && (
        <ActivityHourDialog
          key={`${selected.weekday}:${selected.hour}`}
          query={model.applied}
          cell={selected}
          expectedMeta={model.result.meta}
          reportError={model.reportError}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
