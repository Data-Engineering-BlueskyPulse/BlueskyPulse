import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../../../components/shared/ConfirmDialog';
import { FormFeedback } from '../../../components/shared/FormFeedback';
import { displayTime } from '../../../lib/display-time';
import {
  getCatalogueTopics,
  getCatalogueWatchlists,
  getTrackedHashtags,
  setHashtagEnabled,
  setTopicEnabled,
  setWatchlistEnabled,
} from '../api/catalogue.api';
import {
  useCatalogueList,
  type CatalogueListState,
} from '../hooks/useCatalogueList';
import { savedMessage } from '../lib/saved-message';
import type {
  CatalogueTopic,
  CatalogueWatchlist,
} from '../types/catalogue.types';
import { RuleSetDialog } from './RuleSetDialog';
import { TrackHashtagDialog } from './TrackHashtagDialog';

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

// What the open dialog is about; `label` is how the item is named to the user.
type Toggle = {
  label: string;
  enabled: boolean;
  apply: () => Promise<unknown>;
};

export function TopicsTable({ canManage }: { canManage: boolean }) {
  const { state, retry, reload } = useCatalogueList(getCatalogueTopics);
  const [editing, setEditing] = useState<CatalogueTopic | 'new' | null>(null);
  const [toggle, setToggle] = useState<Toggle | null>(null);
  return (
    <>
      {canManage && (
        <Toolbar label="New topic" onClick={() => setEditing('new')} />
      )}
      <CatalogueList
        state={state}
        onRetry={retry}
        noun="topics"
        columns={['Topic', 'Keywords', 'Hashtags', 'Status', 'Last changed']}
        hasActions={canManage}
        row={(topic) => (
          <tr key={topic.id}>
            <NameCell name={topic.name} id={topic.id} />
            <td>
              <Rules values={topic.keywords} />
            </td>
            <td>
              <Rules values={topic.hashtags} prefix="#" />
            </td>
            <StatusCell enabled={topic.enabled} />
            <td className="num catalogue-changed">
              {displayTime(topic.updated_at, browserTimezone())}
            </td>
            {canManage && (
              <RowActions
                label={topic.name}
                enabled={topic.enabled}
                onEdit={() => setEditing(topic)}
                onToggle={() =>
                  setToggle({
                    label: topic.name,
                    enabled: !topic.enabled,
                    apply: () => setTopicEnabled(topic.id, !topic.enabled),
                  })
                }
              />
            )}
          </tr>
        )}
      />
      {editing && (
        <RuleSetDialog
          target={{ kind: 'topic', item: editing === 'new' ? null : editing }}
          onSaved={reload}
          onClose={() => setEditing(null)}
        />
      )}
      {toggle && (
        <ToggleDialog
          toggle={toggle}
          noun="topic"
          onDone={reload}
          onClose={() => setToggle(null)}
        />
      )}
    </>
  );
}

export function WatchlistsTable({ canManage }: { canManage: boolean }) {
  const { state, retry, reload } = useCatalogueList(getCatalogueWatchlists);
  const [editing, setEditing] = useState<CatalogueWatchlist | 'new' | null>(
    null,
  );
  const [toggle, setToggle] = useState<Toggle | null>(null);
  return (
    <>
      {canManage && (
        <Toolbar label="New watchlist" onClick={() => setEditing('new')} />
      )}
      <CatalogueList
        state={state}
        onRetry={retry}
        noun="watchlists"
        columns={['Watchlist', 'Keywords', 'Status', 'Last changed']}
        hasActions={canManage}
        row={(watchlist) => (
          <tr key={watchlist.id}>
            <NameCell name={watchlist.name} id={watchlist.id} />
            <td>
              <Rules values={watchlist.keywords} />
            </td>
            <StatusCell enabled={watchlist.enabled} />
            <td className="num catalogue-changed">
              {displayTime(watchlist.updated_at, browserTimezone())}
            </td>
            {canManage && (
              <RowActions
                label={watchlist.name}
                enabled={watchlist.enabled}
                onEdit={() => setEditing(watchlist)}
                onToggle={() =>
                  setToggle({
                    label: watchlist.name,
                    enabled: !watchlist.enabled,
                    apply: () =>
                      setWatchlistEnabled(watchlist.id, !watchlist.enabled),
                  })
                }
              />
            )}
          </tr>
        )}
      />
      {editing && (
        <RuleSetDialog
          target={{
            kind: 'watchlist',
            item: editing === 'new' ? null : editing,
          }}
          onSaved={reload}
          onClose={() => setEditing(null)}
        />
      )}
      {toggle && (
        <ToggleDialog
          toggle={toggle}
          noun="watchlist"
          onDone={reload}
          onClose={() => setToggle(null)}
        />
      )}
    </>
  );
}

export function HashtagsTable({ canManage }: { canManage: boolean }) {
  const { state, retry, reload } = useCatalogueList(getTrackedHashtags);
  const [isAdding, setIsAdding] = useState(false);
  const [toggle, setToggle] = useState<Toggle | null>(null);
  return (
    <>
      {canManage && (
        <Toolbar label="Track hashtag" onClick={() => setIsAdding(true)} />
      )}
      <CatalogueList
        state={state}
        onRetry={retry}
        noun="tracked hashtags"
        columns={['Hashtag', 'Status']}
        hasActions={canManage}
        row={(tracked) => (
          <tr key={tracked.hashtag}>
            <th scope="row">#{tracked.hashtag}</th>
            <StatusCell enabled={tracked.enabled} />
            {canManage && (
              <RowActions
                label={`#${tracked.hashtag}`}
                enabled={tracked.enabled}
                onToggle={() =>
                  setToggle({
                    label: `#${tracked.hashtag}`,
                    enabled: !tracked.enabled,
                    apply: () =>
                      setHashtagEnabled(tracked.hashtag, !tracked.enabled),
                  })
                }
              />
            )}
          </tr>
        )}
      />
      {isAdding && (
        <TrackHashtagDialog
          onSaved={reload}
          onClose={() => setIsAdding(false)}
        />
      )}
      {toggle && (
        <ToggleDialog
          toggle={toggle}
          noun="hashtag"
          onDone={reload}
          onClose={() => setToggle(null)}
        />
      )}
    </>
  );
}

function Toolbar({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="catalogue-toolbar">
      <button type="button" className="btn" onClick={onClick}>
        {label}
      </button>
    </div>
  );
}

function ToggleDialog({
  toggle,
  noun,
  onDone,
  onClose,
}: {
  toggle: Toggle;
  noun: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const verb = toggle.enabled ? 'Enable' : 'Disable';
  return (
    <ConfirmDialog
      title={`${verb} ${noun}`}
      confirmLabel={`${verb} ${noun}`}
      successMessage={savedMessage(toggle.label)}
      onConfirm={async () => {
        await toggle.apply();
        onDone();
      }}
      onClose={onClose}
    >
      <p>
        {toggle.enabled
          ? `${toggle.label} is matched again from the next processing batch.`
          : `${toggle.label} stops being matched from the next processing batch.`}{' '}
        Earlier data keeps its classification, and every workspace is affected.
      </p>
    </ConfirmDialog>
  );
}

function CatalogueList<T>({
  state,
  onRetry,
  noun,
  columns,
  hasActions,
  row,
}: {
  state: CatalogueListState<T>;
  onRetry: () => void;
  noun: string;
  columns: string[];
  hasActions: boolean;
  row: (item: T) => ReactNode;
}) {
  if (state.status === 'loading')
    return (
      <p role="status" className="muted">
        Loading {noun}…
      </p>
    );
  if (state.status === 'failed')
    return (
      <div className="panel-state flex flex-col gap-[10px] items-start">
        <FormFeedback error={state.error} />
        <button type="button" className="btn btn-sec" onClick={onRetry}>
          Retry {noun}
        </button>
      </div>
    );
  if (state.items.length === 0)
    return <p className="muted">No {noun} have been set up yet.</p>;
  return (
    <div
      className="tbl-wrap catalogue-table"
      tabIndex={0}
      role="region"
      aria-label={`${noun} table scroll area`}
    >
      <table aria-label={`Shared ${noun}`}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
            {hasActions && (
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>{state.items.map(row)}</tbody>
      </table>
    </div>
  );
}

function RowActions({
  label,
  enabled,
  onEdit,
  onToggle,
}: {
  label: string;
  enabled: boolean;
  onEdit?: () => void;
  onToggle: () => void;
}) {
  return (
    <td>
      <div className="row-actions flex gap-[4px] justify-end">
        {onEdit && (
          <button type="button" className="btn-ghost sm" onClick={onEdit}>
            Edit<span className="sr-only"> {label}</span>
          </button>
        )}
        <button
          type="button"
          className={enabled ? 'btn-ghost sm danger' : 'btn-ghost sm'}
          onClick={onToggle}
        >
          {enabled ? 'Disable' : 'Enable'}
          <span className="sr-only"> {label}</span>
        </button>
      </div>
    </td>
  );
}

function NameCell({ name, id }: { name: string; id: string }) {
  return (
    <th scope="row">
      {name}
      <span className="catalogue-id">{id}</span>
    </th>
  );
}

function Rules({ values, prefix = '' }: { values: string[]; prefix?: string }) {
  if (values.length === 0) return <span className="muted">None</span>;
  return (
    <span className="catalogue-rules">
      {values.map((value) => (
        <span className="pill" key={value}>
          {prefix}
          {value}
        </span>
      ))}
    </span>
  );
}

function StatusCell({ enabled }: { enabled: boolean }) {
  return (
    <td>
      <span
        className={
          enabled ? 'pill catalogue-status' : 'pill prop catalogue-status'
        }
      >
        {enabled ? 'Enabled' : 'Disabled'}
      </span>
    </td>
  );
}
