import { request } from '../../../lib/http';
import type {
  CatalogueItems,
  CatalogueTopic,
  CatalogueWatchlist,
  Saved,
  TopicWrite,
  TrackedHashtag,
  WatchlistWrite,
} from '../types/catalogue.types';

const list =
  <T>(path: string) =>
  (signal?: AbortSignal) =>
    request<CatalogueItems<T>>(path, 'GET', undefined, signal).then(
      (body) => body.items,
    );

const item = (collection: string, id: string) =>
  `/catalogue/${collection}/${encodeURIComponent(id)}`;

export const getCatalogueTopics = list<CatalogueTopic>('/catalogue/topics');
export const getCatalogueWatchlists = list<CatalogueWatchlist>(
  '/catalogue/watchlists',
);
export const getTrackedHashtags = list<TrackedHashtag>('/catalogue/hashtags');

export const createTopic = (write: TopicWrite) =>
  request<Saved<CatalogueTopic>>('/catalogue/topics', 'POST', write);
export const updateTopic = (id: string, write: TopicWrite) =>
  request<Saved<CatalogueTopic>>(item('topics', id), 'PUT', write);
export const setTopicEnabled = (id: string, enabled: boolean) =>
  request<Saved<CatalogueTopic>>(`${item('topics', id)}/enabled`, 'PUT', {
    enabled,
  });

export const createWatchlist = (write: WatchlistWrite) =>
  request<Saved<CatalogueWatchlist>>('/catalogue/watchlists', 'POST', write);
export const updateWatchlist = (id: string, write: WatchlistWrite) =>
  request<Saved<CatalogueWatchlist>>(item('watchlists', id), 'PUT', write);
export const setWatchlistEnabled = (id: string, enabled: boolean) =>
  request<Saved<CatalogueWatchlist>>(
    `${item('watchlists', id)}/enabled`,
    'PUT',
    { enabled },
  );

export const trackHashtag = (hashtag: string) =>
  request<Saved<TrackedHashtag>>('/catalogue/hashtags', 'POST', { hashtag });
export const setHashtagEnabled = (hashtag: string, enabled: boolean) =>
  request<Saved<TrackedHashtag>>(
    `${item('hashtags', hashtag)}/enabled`,
    'PUT',
    {
      enabled,
    },
  );
