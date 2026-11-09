import { Link } from 'react-router';
import { useTopicCatalogue } from '../hooks/useTopicCatalogue';
import { usePreferencesForm } from '../hooks/usePreferencesForm';
import { PreferenceFields } from '../components/PreferenceFields';
import { SharedTopicCatalogue } from '../components/SharedTopicCatalogue';
import { FormFeedback } from '../../../components/shared/FormFeedback';

export function ViewingPreferencesPage({
  permissions,
}: {
  permissions: string[];
}) {
  const catalogue = useTopicCatalogue(permissions);
  const form = usePreferencesForm(catalogue);

  return (
    <section className="preferences-page max-w-[880px]">
      <header className="page-heading">
        <h1>Viewing preferences</h1>
        <p>
          Choose topics from the shared analytics catalogue. Your choices only
          change your view; they do not change collection or processing rules.
        </p>
        <Link
          className="btn-ghost sm"
          to="/onboarding"
          state={{ from: '/preferences' }}
        >
          Run guided setup
        </Link>
      </header>
      <form
        className="analytics-panel"
        onSubmit={(event) => {
          event.preventDefault();
          form.save();
        }}
      >
        <PreferenceFields value={form.values} onChange={form.updateFields} />
        <SharedTopicCatalogue
          catalogue={catalogue}
          selected={form.values.selectedTopics}
          onChange={(selectedTopics) => form.updateFields({ selectedTopics })}
        />
        <FormFeedback error={form.error} />
        <div className="preference-actions flex flex-wrap gap-[12px] mt-[20px]">
          <button className="button primary" type="submit">
            Save preferences
          </button>
          <button
            className="button"
            type="button"
            onClick={form.resetToDefaults}
          >
            {form.hasExistingPreferences ? 'Reset to defaults' : 'Skip for now'}
          </button>
        </div>
        {form.hasSaved && (
          <p role="status">
            {form.isPersistent
              ? 'Preferences saved.'
              : 'Preferences are saved for this session only. Browser storage is unavailable.'}
          </p>
        )}
      </form>
    </section>
  );
}
