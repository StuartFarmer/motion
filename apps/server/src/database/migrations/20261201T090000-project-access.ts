import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_uuid_v7(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text,
    icon text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, id)
  )`.execute(db);
  await sql`CREATE TABLE project_members (
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('reader', 'writer', 'admin')),
    PRIMARY KEY (project_id, user_id)
  )`.execute(db);
  await sql`CREATE INDEX project_members_user_idx ON project_members (user_id)`.execute(
    db,
  );
  await sql`ALTER TABLE users ADD COLUMN is_space_guest boolean NOT NULL DEFAULT false`.execute(
    db,
  );
  await sql`ALTER TABLE spaces
    ADD COLUMN icon text,
    ADD COLUMN project_id uuid,
    ADD COLUMN inherit_project_access boolean NOT NULL DEFAULT false,
    ADD FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id),
    ADD CHECK (NOT is_personal OR project_id IS NULL)`.execute(db);
  await sql`CREATE INDEX spaces_project_idx ON spaces (project_id)`.execute(db);
  await sql`INSERT INTO projects (id, workspace_id, name) SELECT id, id, 'General' FROM workspaces`.execute(
    db,
  );
  await sql`INSERT INTO project_members (project_id, user_id, role)
    SELECT workspace_id, id, 'admin' FROM users
    WHERE role = 'owner' AND workspace_id IS NOT NULL AND deleted_at IS NULL`.execute(
    db,
  );
  await sql`UPDATE spaces SET project_id = workspace_id WHERE NOT is_personal`.execute(
    db,
  );
  await sql`CREATE TABLE space_access_overrides (
    space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('none', 'reader', 'writer', 'admin')),
    PRIMARY KEY (space_id, user_id)
  )`.execute(db);
  await sql`CREATE INDEX space_access_overrides_user_idx ON space_access_overrides (user_id)`.execute(
    db,
  );
  await sql`ALTER TABLE workspace_invitations
    ADD COLUMN project_id uuid REFERENCES projects(id) ON DELETE CASCADE,
    ADD COLUMN space_id uuid REFERENCES spaces(id) ON DELETE CASCADE,
    ADD COLUMN access_role text CHECK (access_role IN ('reader', 'writer')),
    ADD CHECK ((project_id IS NOT NULL OR space_id IS NOT NULL) = (access_role IS NOT NULL)),
    ADD CHECK (access_role IS NULL OR role = 'member')`.execute(db);

  await sql`CREATE VIEW effective_space_members AS
    WITH grants AS (
      SELECT space_id, user_id, role, false AS inherited
      FROM space_members WHERE user_id IS NOT NULL
      UNION ALL
      SELECT sm.space_id, gu.user_id, sm.role, false
      FROM space_members sm JOIN group_users gu ON gu.group_id = sm.group_id
      UNION ALL
      SELECT s.id, pm.user_id, CASE WHEN pm.role = 'admin' THEN 'writer' ELSE pm.role END, true
      FROM project_members pm JOIN spaces s ON s.project_id = pm.project_id
      WHERE s.inherit_project_access
    ), resolved AS (
      SELECT space_id, user_id, bool_or(inherited) AS inherited,
        (array_agg(role ORDER BY
          CASE role WHEN 'admin' THEN 3 WHEN 'writer' THEN 2 WHEN 'reader' THEN 1 ELSE 0 END DESC))[1] AS role
      FROM grants GROUP BY space_id, user_id
    )
    SELECT r.space_id, r.user_id, coalesce(o.role, r.role) AS role,
      (r.inherited OR u.is_space_guest OR o.role IS NOT NULL) AS scoped
    FROM resolved r
    JOIN spaces s ON s.id = r.space_id
    JOIN users u ON u.id = r.user_id AND u.workspace_id = s.workspace_id
    LEFT JOIN space_access_overrides o ON o.space_id = r.space_id AND o.user_id = r.user_id
    WHERE u.deleted_at IS NULL AND s.deleted_at IS NULL AND coalesce(o.role, r.role) IN ('reader', 'writer', 'admin')`.execute(
    db,
  );
}

export async function down(db: Kysely<any>): Promise<void> {
  const used = await sql`SELECT 1 FROM users WHERE is_space_guest
    UNION ALL SELECT 1 FROM project_members pm JOIN users u ON u.id = pm.user_id
      WHERE pm.project_id <> u.workspace_id OR pm.role <> 'admin' OR u.role IS DISTINCT FROM 'owner'
    UNION ALL SELECT 1 FROM space_access_overrides
    UNION ALL SELECT 1 FROM workspace_invitations WHERE access_role IS NOT NULL
    UNION ALL SELECT 1 FROM projects WHERE id <> workspace_id OR name <> 'General' OR description IS NOT NULL OR icon IS NOT NULL
    UNION ALL SELECT 1 FROM spaces WHERE inherit_project_access OR icon IS NOT NULL
    LIMIT 1`.execute(db);
  if (used.rows.length) {
    throw new Error(
      'Resolve project memberships, scoped invites, and space overrides before rollback',
    );
  }
  await sql`DROP VIEW effective_space_members`.execute(db);
  await sql`ALTER TABLE workspace_invitations DROP COLUMN project_id, DROP COLUMN space_id, DROP COLUMN access_role`.execute(
    db,
  );
  await sql`DROP TABLE space_access_overrides`.execute(db);
  await sql`ALTER TABLE spaces DROP COLUMN project_id, DROP COLUMN inherit_project_access, DROP COLUMN icon`.execute(
    db,
  );
  await sql`ALTER TABLE users DROP COLUMN is_space_guest`.execute(db);
  await sql`DROP TABLE project_members`.execute(db);
  await sql`DROP TABLE projects`.execute(db);
}
