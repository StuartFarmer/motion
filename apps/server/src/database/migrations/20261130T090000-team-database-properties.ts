import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    CREATE TABLE team_database_properties (
      database_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      id uuid NOT NULL,
      name text NOT NULL,
      kind text NOT NULL,
      options jsonb NOT NULL DEFAULT '[]',
      revision integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (database_id, id)
    )
  `.execute(db);
  await sql`CREATE UNIQUE INDEX team_property_names
    ON team_database_properties (database_id, lower(name))`.execute(db);
  await sql`
    CREATE TABLE team_database_cells (
      database_id uuid NOT NULL,
      property_id uuid NOT NULL,
      record_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      value jsonb NOT NULL,
      PRIMARY KEY (database_id, property_id, record_id),
      FOREIGN KEY (database_id, property_id)
        REFERENCES team_database_properties(database_id, id) ON DELETE CASCADE
    )
  `.execute(db);
  await sql`CREATE INDEX team_cells_record ON team_database_cells(record_id)`.execute(
    db,
  );
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('team_database_cells').execute();
  await db.schema.dropTable('team_database_properties').execute();
}
