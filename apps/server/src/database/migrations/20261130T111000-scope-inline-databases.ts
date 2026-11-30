import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`ALTER TABLE pages ADD COLUMN team_database_id uuid`.execute(db);
  await sql`ALTER TABLE team_database_properties ADD COLUMN block_id uuid`.execute(
    db,
  );
  await sql`ALTER TABLE team_database_cells ADD COLUMN block_id uuid`.execute(
    db,
  );
  await sql`UPDATE team_database_properties SET block_id = database_id`.execute(
    db,
  );
  await sql`UPDATE team_database_cells SET block_id = database_id`.execute(db);
  await sql`ALTER TABLE team_database_cells
    ALTER COLUMN block_id SET NOT NULL,
    DROP CONSTRAINT team_database_cells_database_id_property_id_fkey,
    DROP CONSTRAINT team_database_cells_pkey`.execute(db);
  await sql`ALTER TABLE team_database_properties
    ALTER COLUMN block_id SET NOT NULL, DROP CONSTRAINT team_database_properties_pkey,
    ADD PRIMARY KEY (database_id, block_id, id)`.execute(db);
  await sql`DROP INDEX team_property_names`.execute(db);
  await sql`CREATE UNIQUE INDEX team_property_names ON team_database_properties (database_id, block_id, lower(name))`.execute(
    db,
  );
  await sql`ALTER TABLE team_database_cells
    ADD PRIMARY KEY (database_id, block_id, property_id, record_id),
    ADD FOREIGN KEY (database_id, block_id, property_id)
      REFERENCES team_database_properties(database_id, block_id, id) ON DELETE CASCADE`.execute(
    db,
  );
}

export async function down(db: Kysely<any>): Promise<void> {
  // Flattening independent databases can merge unrelated records and duplicate names.
  const used = await sql`SELECT 1 FROM pages WHERE team_database_id IS NOT NULL
    UNION ALL SELECT 1 FROM team_database_properties WHERE block_id <> database_id LIMIT 1`.execute(
    db,
  );
  if (used.rows.length)
    throw new Error(
      'Move or export independent databases before reversing this migration',
    );
  await sql`ALTER TABLE team_database_cells DROP CONSTRAINT team_database_cells_database_id_block_id_property_id_fkey,
    DROP CONSTRAINT team_database_cells_pkey, DROP COLUMN block_id`.execute(db);
  await sql`DROP INDEX team_property_names`.execute(db);
  await sql`ALTER TABLE team_database_properties DROP CONSTRAINT team_database_properties_pkey,
    DROP COLUMN block_id, ADD PRIMARY KEY (database_id, id)`.execute(db);
  await sql`CREATE UNIQUE INDEX team_property_names ON team_database_properties (database_id, lower(name))`.execute(
    db,
  );
  await sql`ALTER TABLE team_database_cells ADD PRIMARY KEY (database_id, property_id, record_id),
    ADD FOREIGN KEY (database_id, property_id) REFERENCES team_database_properties(database_id, id) ON DELETE CASCADE`.execute(
    db,
  );
  await sql`ALTER TABLE pages DROP COLUMN team_database_id`.execute(db);
}
