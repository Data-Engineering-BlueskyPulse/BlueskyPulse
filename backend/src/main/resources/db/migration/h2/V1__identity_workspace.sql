CREATE TABLE app.user_account (
 id uuid PRIMARY KEY, email varchar(254) NOT NULL UNIQUE,
 password_hash text NOT NULL, display_name varchar(80) NOT NULL,
 created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE app.workspace (
 id uuid PRIMARY KEY, name varchar(100) NOT NULL, description varchar(500) NOT NULL DEFAULT '',
 created_by uuid NOT NULL REFERENCES app.user_account(id), created_at timestamp with time zone NOT NULL DEFAULT now()
);
CREATE TABLE app.workspace_membership (
 id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE REFERENCES app.user_account(id),
 workspace_id uuid NOT NULL REFERENCES app.workspace(id), role varchar(10) NOT NULL CHECK(role IN ('ADMIN','USER')),
 UNIQUE(user_id,workspace_id)
);
CREATE TABLE app.pipeline_binding (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL UNIQUE REFERENCES app.workspace(id),
 source_key text UNIQUE, status text NOT NULL DEFAULT 'pending' CHECK(status='pending')
);
CREATE TABLE app.permission_override (
 membership_id uuid NOT NULL REFERENCES app.workspace_membership(id),
 permission_code text NOT NULL CHECK(permission_code IN ('analytics.read','evidence.read','workspace.read','workspace.update','topics.read','topics.manage','hashtags.read','hashtags.manage','watchlists.read','watchlists.manage','permissions.read','permissions.manage')),
 effect text NOT NULL CHECK(effect IN ('ALLOW','DENY')), PRIMARY KEY(membership_id,permission_code)
);
CREATE TABLE app.permission_audit (
 id uuid PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES app.workspace(id),
 actor_id uuid NOT NULL REFERENCES app.user_account(id), subject_membership_id uuid REFERENCES app.workspace_membership(id),
 action text NOT NULL, before_value json, after_value json, created_at timestamp with time zone NOT NULL DEFAULT now()
);
-- Spring Session JDBC PostgreSQL schema; namespace owned by Flyway.
CREATE TABLE app.spring_session (
 primary_id CHAR(36) NOT NULL, session_id CHAR(36) NOT NULL, creation_time BIGINT NOT NULL,
 last_access_time BIGINT NOT NULL, max_inactive_interval INT NOT NULL, expiry_time BIGINT NOT NULL,
 principal_name VARCHAR(100), CONSTRAINT spring_session_pk PRIMARY KEY(primary_id)
);
CREATE UNIQUE INDEX spring_session_ix1 ON app.spring_session(session_id);
CREATE INDEX spring_session_ix2 ON app.spring_session(expiry_time);
CREATE INDEX spring_session_ix3 ON app.spring_session(principal_name);
CREATE TABLE app.spring_session_attributes (
 session_primary_id CHAR(36) NOT NULL, attribute_name VARCHAR(200) NOT NULL, attribute_bytes BINARY LARGE OBJECT NOT NULL,
 CONSTRAINT spring_session_attributes_pk PRIMARY KEY(session_primary_id,attribute_name),
 CONSTRAINT spring_session_attributes_fk FOREIGN KEY(session_primary_id) REFERENCES app.spring_session(primary_id) ON DELETE CASCADE
);
