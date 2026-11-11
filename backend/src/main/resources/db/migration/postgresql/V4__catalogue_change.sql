-- Audit of edits the app makes to the shared pipeline catalogue (topics, watchlists, hashtags).
CREATE TABLE app.catalogue_change (
 id uuid PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES app.workspace(id),
 actor_id uuid NOT NULL REFERENCES app.user_account(id),
 kind varchar(20) NOT NULL,
 item_id varchar(256) NOT NULL,
 action varchar(20) NOT NULL,
 after_value text NOT NULL,
 created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX catalogue_change_item_ix ON app.catalogue_change(kind, item_id, created_at);
