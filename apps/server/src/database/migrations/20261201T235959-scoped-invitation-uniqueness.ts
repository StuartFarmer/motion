import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE workspace_invitations
    DROP CONSTRAINT invitations_email_workspace_id_unique,
    ADD CONSTRAINT invitations_email_scope_unique UNIQUE NULLS NOT DISTINCT
      (email, workspace_id, project_id, space_id, access_role)`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  // PostgreSQL refuses the rollback if distinct pending scopes would collapse.
  await sql`ALTER TABLE workspace_invitations
    DROP CONSTRAINT invitations_email_scope_unique,
    ADD CONSTRAINT invitations_email_workspace_id_unique UNIQUE (email, workspace_id)`.execute(
    db,
  );
}
