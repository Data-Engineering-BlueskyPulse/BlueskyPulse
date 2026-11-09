CREATE TABLE app.workspace_invitation (
 id uuid PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES app.workspace(id),
 email varchar(254) NOT NULL,
 role varchar(10) NOT NULL CHECK(role IN ('ADMIN','USER')),
 code_hash text NOT NULL,
 status varchar(10) NOT NULL CHECK(status IN ('PENDING','ACCEPTED','REJECTED','REVOKED')),
 failed_attempts int NOT NULL DEFAULT 0,
 invited_by uuid NOT NULL REFERENCES app.user_account(id),
 created_at timestamp with time zone NOT NULL DEFAULT now(),
 expires_at timestamp with time zone NOT NULL,
 responded_at timestamp with time zone
);
CREATE INDEX workspace_invitation_workspace_ix ON app.workspace_invitation(workspace_id, status);
CREATE INDEX workspace_invitation_email_ix ON app.workspace_invitation(email, status);
