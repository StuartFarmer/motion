import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    ALTER TABLE pages ADD COLUMN record_status text NOT NULL DEFAULT 'todo'
      CHECK (record_status IN ('todo', 'in-progress', 'done'))
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable('pages').dropColumn('record_status').execute();
}
