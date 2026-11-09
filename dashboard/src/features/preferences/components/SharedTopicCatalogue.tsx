import type { ComponentType } from 'react';
import type { TopicCatalogue } from '../hooks/useTopicCatalogue';
import type { TopicLabel } from '../../topics/types/topic-activity.types';
import { TopicSelection } from './TopicSelection';

type TopicPickerProps = {
  labels: TopicLabel[];
  selected: string[];
  onChange: (ids: string[]) => void;
};
import { FormFeedback } from '../../../components/shared/FormFeedback';

type Props = {
  catalogue: TopicCatalogue & { retry: () => void };
  selected: string[];
  onChange: (ids: string[]) => void;
  Picker?: ComponentType<TopicPickerProps>;
};

// Catalogue loading/permission/error states are shared; the picker varies.
export function SharedTopicCatalogue({
  catalogue,
  selected,
  onChange,
  Picker = TopicSelection,
}: Props) {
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
          <Picker
            labels={catalogue.labels}
            selected={selected}
            onChange={onChange}
          />
        </>
      );
  }
}
