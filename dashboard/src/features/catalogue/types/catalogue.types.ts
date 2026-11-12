// The shared catalogue the processing pipeline reads for each new batch.
export type CatalogueTopic = {
  id: string;
  name: string;
  keywords: string[];
  hashtags: string[];
  enabled: boolean;
  updated_at: string;
};

export type CatalogueWatchlist = {
  id: string;
  name: string;
  keywords: string[];
  enabled: boolean;
  updated_at: string;
};

export type TrackedHashtag = { hashtag: string; enabled: boolean };

export type CatalogueItems<T> = { items: T[] };

// A save is never reported as applied: the pipeline publishes no record of it.
export type Saved<T> = {
  item: T;
  pipeline_application: { status: 'unconfirmed' };
};

export type TopicWrite = {
  id?: string;
  name: string;
  keywords: string[];
  hashtags: string[];
  updated_at?: string;
};

export type WatchlistWrite = {
  id?: string;
  name: string;
  keywords: string[];
  updated_at?: string;
};
