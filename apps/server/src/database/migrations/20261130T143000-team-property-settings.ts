import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE team_database_properties
    ADD COLUMN settings jsonb NOT NULL DEFAULT '{}'::jsonb`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  const used = await sql`SELECT 1 FROM team_database_properties
    WHERE settings <> '{}'::jsonb OR kind NOT IN ('text','number','date','checkbox','url','select','multi-select')
    LIMIT 1`.execute(db);
  const timed =
    await sql`SELECT 1 FROM team_database_cells c JOIN team_database_properties p
    ON (c.database_id,c.block_id,c.property_id) = (p.database_id,p.block_id,p.id)
    WHERE p.kind = 'date' AND length(c.value #>> '{}') > 10 LIMIT 1`.execute(
      db,
    );
  if (used.rows.length || timed.rows.length)
    throw new Error(
      'Convert new property types, timed values and settings before rolling back',
    );
  await sql`ALTER TABLE team_database_properties DROP COLUMN settings`.execute(
    db,
  );
}
