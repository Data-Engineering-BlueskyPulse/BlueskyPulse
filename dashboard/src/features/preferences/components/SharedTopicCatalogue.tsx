import type { TopicCatalogue } from '../hooks/useTopicCatalogue';
import { TopicSelection } from './TopicSelection';
import { FormFeedback } from '../../../components/shared/FormFeedback';

type Props = {
  catalogue: TopicCatalogue & { retry: () => void };
  selected: string[];
  onChange: (ids: string[]) => void;
};

export function SharedTopicCatalogue({ catalogue, selected, onChange }: Props) {
  switch (catalogue.status) {
    case 'loading':
      return <p>Loading shared topics…</p>;
    case 'unavailable':
      return (
        <p>
          The shared analytics source is not connected yet. You can still save
          your viewing preferences.
        </p>
      );
    case 'forbidden':
      return (
        <p>
          Your account cannot access analytics topics. Other viewing preferences
          are available.
        </p>
      );
    case 'failed':
      return (
        <>
          <FormFeedback error={catalogue.error} />
          <button type="button" className="button" onClick={catalogue.retry}>
            Retry catalogue
          </button>
        </>
      );
    case 'available':
      return (
        <>
          {catalogue.isDemo && (
            <p className="demo-data-notice">Demo topic catalogue</p>
          )}
          <TopicSelection
            labels={catalogue.labels}
            selected={selected}
            onChange={onChange}
          />
        </>
      );
  }
}
