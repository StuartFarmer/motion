import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>) {
  await sql`ALTER TABLE workspaces ADD COLUMN project_owner_id uuid REFERENCES users(id) ON DELETE SET NULL`.execute(
    db,
  );
  await sql`UPDATE workspaces w SET project_owner_id = (
    SELECT u.id FROM users u WHERE u.workspace_id = w.id AND u.role = 'owner'
      AND u.deleted_at IS NULL AND u.deactivated_at IS NULL
    ORDER BY u.created_at, u.id LIMIT 1
  )`.execute(db);
}

export async function down(db: Kysely<any>) {
  await db.schema
    .alterTable('workspaces')
    .dropColumn('project_owner_id')
    .execute();
}
