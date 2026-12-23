import { sql, type RawBuilder, type SqlBool } from 'kysely';
import type { User } from '@docmost/db/types/entity.types';
import type { KyselyTransaction } from '@docmost/db/types/kysely.types';
import { visibleModelTargets } from './database-model';

export async function copyDatabaseRecords(
  trx: KyselyTransaction,
  copies: Map<string, string>,
  user: User,
  pageAcl: RawBuilder<SqlBool>,
) {
  const mapping = sql`SELECT key::uuid AS old_id, value::uuid AS new_id
    FROM jsonb_each_text(${JSON.stringify(Object.fromEntries(copies))}::text::jsonb)`;

  // A legacy table uses its page ID for both its block and title column.
  await sql`WITH copies AS (${mapping})
    INSERT INTO team_database_properties (database_id, block_id, id, name, kind, options, settings, created_at)
    SELECT owner.new_id,
      CASE WHEN p.block_id = p.database_id THEN owner.new_id ELSE p.block_id END,
      CASE WHEN p.id = p.block_id AND p.block_id = p.database_id THEN owner.new_id ELSE p.id END,
      p.name, p.kind, p.options,
      CASE
        WHEN p.kind = 'relation' AND target.new_id IS NOT NULL THEN
          p.settings || jsonb_build_object('targetPageId', target.new_id,
            'targetBlockId', CASE WHEN p.settings->>'targetBlockId' = target.old_id::text
              THEN target.new_id::text ELSE p.settings->>'targetBlockId' END)
        WHEN p.kind IN ('lookup','rollup') AND lookup_target.new_id IS NOT NULL
          AND relation.settings->>'targetBlockId' = lookup_target.old_id::text
          AND p.settings->>'targetPropertyId' = lookup_target.old_id::text THEN
          p.settings || jsonb_build_object('targetPropertyId', lookup_target.new_id)
        ELSE p.settings END,
      p.created_at
    FROM team_database_properties p JOIN copies owner ON owner.old_id = p.database_id
    LEFT JOIN copies target ON target.old_id::text = p.settings->>'targetPageId'
    LEFT JOIN team_database_properties relation ON relation.database_id = p.database_id
      AND relation.block_id = p.block_id AND relation.kind = 'relation'
      AND relation.id::text = p.settings->>'relationPropertyId'
    LEFT JOIN copies lookup_target ON lookup_target.old_id::text = relation.settings->>'targetPageId'`.execute(
    trx,
  );

  const { rows: links } = await sql<{
    databaseId: string;
    blockId: string;
    propertyId: string;
    recordId: string;
    sourceId: string;
    targetPageId: string;
    targetBlockId: string;
    value: string[];
  }>`WITH copies AS (${mapping}), cells AS (
      SELECT dest.parent_page_id AS database_id, coalesce(dest.team_database_id, dest.parent_page_id) AS block_id,
        c.property_id, dest.id AS record_id, c.value, p.kind, c.database_id AS source_id,
        p.settings->>'targetPageId' AS target_page_id, p.settings->>'targetBlockId' AS target_block_id
      FROM team_database_cells c JOIN copies r ON r.old_id = c.record_id
      JOIN pages dest ON dest.id = r.new_id
      JOIN team_database_properties p ON p.database_id = c.database_id AND p.block_id = c.block_id AND p.id = c.property_id
      LEFT JOIN copies owner ON owner.old_id = c.database_id
      WHERE dest.parent_page_id = coalesce(owner.new_id, c.database_id)
        AND coalesce(dest.team_database_id, c.database_id) = c.block_id
    ), copied_values AS (
      INSERT INTO team_database_cells (database_id, block_id, property_id, record_id, value)
      SELECT database_id, block_id, property_id, record_id, value FROM cells WHERE kind <> 'relation'
    )
    SELECT * FROM cells WHERE kind = 'relation'`.execute(trx);

  const tables = new Map<string, typeof links>();
  for (const cell of links) {
    const key = cell.targetPageId + '/' + cell.targetBlockId;
    const group = tables.get(key);
    if (group) group.push(cell);
    else tables.set(key, [cell]);
  }
  const values = [];
  for (const cells of tables.values()) {
    const { targetPageId, targetBlockId } = cells[0];
    const ids = [...new Set(cells.flatMap((cell) => cell.value))];
    const readable = new Set(
      (
        await visibleModelTargets(
          trx,
          user,
          targetPageId,
          targetBlockId,
          ids,
          pageAcl,
        )
      ).map((r) => r.id),
    );
    for (const cell of cells) {
      // A copied table links to the copied target table. A duplicated row keeps its existing table definition.
      const retarget = copies.has(cell.sourceId) && copies.has(targetPageId);
      const value = cell.value
        .filter((id) => readable.has(id))
        .flatMap((id) => (retarget ? (copies.get(id) ?? []) : id));
      if (value.length)
        values.push({
          database_id: cell.databaseId,
          block_id: cell.blockId,
          property_id: cell.propertyId,
          record_id: cell.recordId,
          value,
        });
    }
  }
  if (values.length) {
    await sql`INSERT INTO team_database_cells (database_id, block_id, property_id, record_id, value)
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(values)}::text::jsonb)
        AS c(database_id uuid, block_id uuid, property_id uuid, record_id uuid, value jsonb)`.execute(
      trx,
    );
  }
}
