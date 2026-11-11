import { useState, type FormEvent } from 'react';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { ModalDialog } from '../../../components/shared/ModalDialog';
import { useToast } from '../../../components/shared/toast-context';
import { errorMessage } from '../../../lib/error-message';
import { trackHashtag } from '../api/catalogue.api';
import { savedMessage } from '../lib/saved-message';

export function TrackHashtagDialog({
  onSaved,
  onClose,
}: {
  onSaved: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [hashtag, setHashtag] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(undefined);
    try {
      const saved = await trackHashtag(hashtag);
      toast.success(savedMessage(`#${saved.item.hashtag}`));
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
      toast.error(errorMessage(failure));
      setIsBusy(false);
    }
  }

  return (
    <ModalDialog title="Track hashtag" onClose={onClose} hasHeaderClose={false}>
      <form className="modal-form" onSubmit={submit} aria-busy={isBusy}>
        <fieldset disabled={isBusy}>
          <label>
            Hashtag
            <input
              value={hashtag}
              onChange={(event) => setHashtag(event.target.value)}
              required
              maxLength={101}
              autoComplete="off"
              spellCheck={false}
              placeholder="#spark…"
              aria-describedby="track-hashtag-help error-hashtag"
            />
          </label>
          <p id="track-hashtag-help" className="note">
            One hashtag without spaces. It is stored in lowercase; a leading #
            is optional.
          </p>
        </fieldset>
        <FormFeedback error={error} />
        <div className="modal-dialog-actions">
          <button
            type="button"
            className="btn btn-sec"
            disabled={isBusy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="btn" disabled={isBusy}>
            {isBusy ? 'Saving…' : 'Track hashtag'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
