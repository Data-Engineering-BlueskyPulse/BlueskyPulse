CREATE TABLE app.workspace_role (
 id uuid PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES app.workspace(id),
 builtin_code varchar(10) CHECK(builtin_code IN ('ADMIN','USER')),
 name varchar(40) NOT NULL,
 description varchar(300) NOT NULL DEFAULT '',
 created_at timestamp with time zone NOT NULL DEFAULT now(),
 UNIQUE(workspace_id, builtin_code),
 UNIQUE(workspace_id, name)
);
CREATE TABLE app.workspace_role_permission (
 role_id uuid NOT NULL REFERENCES app.workspace_role(id) ON DELETE CASCADE,
 permission_code text NOT NULL,
 PRIMARY KEY(role_id, permission_code)
);
ALTER TABLE app.workspace_membership ADD COLUMN role_id uuid REFERENCES app.workspace_role(id);
ALTER TABLE app.workspace_invitation ADD COLUMN role_id uuid REFERENCES app.workspace_role(id);

INSERT INTO app.workspace_role(id, workspace_id, builtin_code, name, description)
SELECT RANDOM_UUID(), w.id, 'ADMIN', 'Admin', 'Full access, including members and roles.' FROM app.workspace w;
INSERT INTO app.workspace_role(id, workspace_id, builtin_code, name, description)
SELECT RANDOM_UUID(), w.id, 'USER', 'User', 'Read-only access to analytics and the posts behind them.' FROM app.workspace w;
INSERT INTO app.workspace_role_permission(role_id, permission_code)
SELECT r.id, p.code FROM app.workspace_role r CROSS JOIN (
 SELECT 'analytics.read' AS code UNION ALL SELECT 'evidence.read' UNION ALL SELECT 'workspace.read'
 UNION ALL SELECT 'topics.read' UNION ALL SELECT 'hashtags.read' UNION ALL SELECT 'watchlists.read') p
WHERE r.builtin_code = 'USER';

UPDATE app.workspace_membership m SET role_id = (
 SELECT r.id FROM app.workspace_role r WHERE r.workspace_id = m.workspace_id AND r.builtin_code = m.role);
UPDATE app.workspace_invitation i SET role_id = (
 SELECT r.id FROM app.workspace_role r WHERE r.workspace_id = i.workspace_id AND r.builtin_code = i.role);

ALTER TABLE app.workspace_membership ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE app.workspace_invitation ALTER COLUMN role_id SET NOT NULL;
ALTER TABLE app.workspace_membership DROP COLUMN role;
ALTER TABLE app.workspace_invitation DROP COLUMN role;
CREATE INDEX workspace_membership_role_ix ON app.workspace_membership(role_id);
CREATE INDEX workspace_invitation_role_ix ON app.workspace_invitation(role_id);
