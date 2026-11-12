import { useState, type FormEvent } from 'react';
import { ChipInput } from '../../../components/shared/ChipInput';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { ModalDialog } from '../../../components/shared/ModalDialog';
import { useToast } from '../../../components/shared/toast-context';
import { errorMessage } from '../../../lib/error-message';
import {
  createTopic,
  createWatchlist,
  updateTopic,
  updateWatchlist,
} from '../api/catalogue.api';
import { savedMessage } from '../lib/saved-message';
import type {
  CatalogueTopic,
  CatalogueWatchlist,
} from '../types/catalogue.types';

type Existing =
  | { kind: 'topic'; item: CatalogueTopic | null }
  | { kind: 'watchlist'; item: CatalogueWatchlist | null };

// Creates or edits a topic or a watchlist; only a topic also matches hashtags.
export function RuleSetDialog({
  target,
  onSaved,
  onClose,
}: {
  target: Existing;
  onSaved: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const { kind, item } = target;
  const noun = kind === 'topic' ? 'Topic' : 'Watchlist';
  const [id, setId] = useState(item?.id ?? '');
  const [name, setName] = useState(item?.name ?? '');
  const [keywords, setKeywords] = useState(item?.keywords ?? []);
  const [hashtags, setHashtags] = useState(
    target.kind === 'topic' ? (target.item?.hashtags ?? []) : [],
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  function save() {
    const write = { name, keywords, updated_at: item?.updated_at };
    if (kind === 'topic')
      return item
        ? updateTopic(item.id, { ...write, hashtags })
        : createTopic({ ...write, id, hashtags });
    return item
      ? updateWatchlist(item.id, write)
      : createWatchlist({ ...write, id });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(undefined);
    try {
      await save();
      toast.success(savedMessage(noun));
      onSaved();
      onClose();
    } catch (failure) {
      setError(failure);
      toast.error(errorMessage(failure));
      setIsBusy(false);
    }
  }

  return (
    <ModalDialog
      title={item ? `Edit ${noun.toLowerCase()}` : `New ${noun.toLowerCase()}`}
      onClose={onClose}
      hasHeaderClose={false}
    >
      <form className="modal-form" onSubmit={submit} aria-busy={isBusy}>
        <fieldset disabled={isBusy}>
          <label>
            ID
            <input
              value={id}
              onChange={(event) => setId(event.target.value)}
              readOnly={item !== null}
              required
              maxLength={64}
              pattern="[a-z][a-z0-9_\-]*"
              autoComplete="off"
              spellCheck={false}
              placeholder="data_engineering…"
              aria-describedby="rule-set-id-help error-id"
            />
          </label>
          <p id="rule-set-id-help" className="note">
            {item
              ? 'The ID cannot change: stored analytics refer to it.'
              : 'Lowercase letters, digits, _ and -, starting with a letter. It cannot be changed later.'}
          </p>
          <label>
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={100}
              autoComplete="off"
              aria-describedby="error-name"
            />
          </label>
          <ChipInput
            label="Keywords"
            values={keywords}
            onChange={setKeywords}
            placeholder="Type a word or phrase, then Enter…"
            describedBy="rule-set-keywords-help error-keywords"
          />
          <p id="rule-set-keywords-help" className="note">
            A post matches when it contains a keyword as whole words. Case and
            extra spaces are ignored.
          </p>
          {kind === 'topic' && (
            <ChipInput
              label="Hashtags"
              values={hashtags}
              onChange={setHashtags}
              prefix="#"
              placeholder="Type a hashtag, then Enter…"
              describedBy="error-hashtags"
            />
          )}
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
            {isBusy ? 'Saving…' : item ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
