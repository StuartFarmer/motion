import { type Kysely, sql } from 'kysely';

// Frozen migration ID, scoped by database_id and used by pre-existing board views.
const statusId = 'f29b1742-7f81-4477-a2ae-c10beeff03dd';

export async function up(db: Kysely<any>): Promise<void> {
  // Name was previously allowed as a custom property, while Title was reserved.
  await sql`INSERT INTO team_database_properties (database_id, id, name, kind)
    SELECT database_id, database_id, 'Title', 'text' FROM team_database_properties
    WHERE lower(name) = 'name'
    ON CONFLICT (database_id, id) DO NOTHING`.execute(db);

  await sql`WITH databases AS (
      SELECT p.id FROM pages p
      WHERE p.content @? '$.** ? (@.type == "subpages" && (@.attrs.layout == "table" || @.attrs.layout == "board"))'
      UNION SELECT database_id FROM team_database_properties
      UNION SELECT parent_page_id FROM pages WHERE record_status <> 'todo'
    )
    INSERT INTO team_database_properties (database_id, id, name, kind, options)
    SELECT id, ${statusId}::uuid, 'Status', 'select', '["To do","In progress","Done"]'::jsonb FROM databases
    WHERE EXISTS (SELECT 1 FROM pages child WHERE child.parent_page_id = databases.id)
    ON CONFLICT DO NOTHING`.execute(db);

  await sql`INSERT INTO team_database_cells (database_id, property_id, record_id, value)
    SELECT p.parent_page_id, property.id, p.id,
      to_jsonb(CASE p.record_status WHEN 'done' THEN 'Done' WHEN 'in-progress' THEN 'In progress' ELSE 'To do' END)
    FROM pages p JOIN team_database_properties property
      ON property.database_id = p.parent_page_id AND property.id = ${statusId}::uuid
    ON CONFLICT DO NOTHING`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  // Preserve editable columns and values. Restore representable moves for the old board.
  await sql`UPDATE pages SET record_status = CASE cell.value #>> '{}'
    WHEN 'Done' THEN 'done' WHEN 'In progress' THEN 'in-progress' ELSE 'todo' END
    FROM team_database_cells cell WHERE cell.record_id = pages.id
    AND cell.database_id = pages.parent_page_id AND cell.property_id = ${statusId}::uuid
    AND cell.value #>> '{}' IN ('To do', 'In progress', 'Done')`.execute(db);
}
