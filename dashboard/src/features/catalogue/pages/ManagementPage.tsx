import { Link, useSearchParams } from 'react-router';
import {
  HashtagsTable,
  TopicsTable,
  WatchlistsTable,
} from '../components/CatalogueTables';

const tabs = [
  { key: 'topics', label: 'Topics', area: 'topics' },
  { key: 'hashtags', label: 'Tracked hashtags', area: 'hashtags' },
  { key: 'watchlists', label: 'Watchlists', area: 'watchlists' },
] as const;

// Shared pipeline catalogue; personal display choices live in Viewing preferences.
export function ManagementPage({ permissions }: { permissions: string[] }) {
  const [search] = useSearchParams();
  const visible = tabs.filter((tab) =>
    permissions.includes(`${tab.area}.read`),
  );
  const active =
    visible.find((tab) => tab.key === search.get('tab')) ?? visible[0];
  const canManage = permissions.includes(`${active.area}.manage`);

  return (
    <>
      <header className="page-heading">
        <div className="page-title flex items-center gap-[12px]">
          <h1>Management</h1>
        </div>
        <p>Topics, tracked hashtags and watchlists used to classify posts.</p>
      </header>
      <p className="notice">
        This catalogue is shared by every workspace. Processing reads it for
        each new batch, so a change affects new posts only and never
        reclassifies earlier data.
      </p>
      <nav
        className="settings-tabs catalogue-tabs flex gap-[4px]"
        aria-label="Catalogue"
      >
        {visible.map((tab) => (
          <Link
            key={tab.key}
            to={`?tab=${tab.key}`}
            replace
            aria-current={tab.key === active.key ? 'page' : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <section className="card catalogue-section" aria-label={active.label}>
        {active.key === 'topics' && <TopicsTable canManage={canManage} />}
        {active.key === 'hashtags' && <HashtagsTable canManage={canManage} />}
        {active.key === 'watchlists' && (
          <WatchlistsTable canManage={canManage} />
        )}
      </section>
    </>
  );
}
