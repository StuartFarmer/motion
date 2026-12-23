import { NotFoundException } from '@nestjs/common';
import type { KyselyDB } from '@docmost/db/types/kysely.types';
import type { User } from '@docmost/db/types/entity.types';
import { pageTitleProperty, type PropertyKind } from '@docmost/editor-ext';
import { sql, type RawBuilder, type SqlBool } from 'kysely';

type PageAcl = RawBuilder<SqlBool>;
export const tableBlockPath = sql`'$.** ? (@.type == "subpages" && (@.attrs.layout == "table" || @.attrs.layout == "board"))'::jsonpath`;

export type ModelRecord = {
  id: string;
  title: string;
  slugId: string;
  spaceSlug: string;
};

// The page ACL expression is correlated with the unaliased pages row.
export function modelTablesQuery(user: User, acl: PageAcl, pageIds?: string[]) {
  return sql`WITH RECURSIVE hosts AS (
    SELECT pages.id, pages.title, pages.content, pages.space_id, pages.slug_id FROM pages
    JOIN spaces ON spaces.id = pages.space_id AND spaces.deleted_at IS NULL
    WHERE pages.workspace_id = ${user.workspaceId} AND pages.deleted_at IS NULL
      AND EXISTS (
        SELECT 1 FROM space_members m WHERE m.space_id = pages.space_id
          AND (m.user_id = ${user.id} OR m.group_id IN (
            SELECT group_id FROM group_users WHERE user_id = ${user.id}
          ))
      )
      ${pageIds ? sql`AND pages.id = ANY(${pageIds}::uuid[])` : sql``}
      AND (pages.content @? ${tableBlockPath}
        OR (pages.content IS NULL AND EXISTS (SELECT 1 FROM team_database_properties p
          WHERE p.database_id = pages.id AND p.block_id = pages.id AND p.id <> pages.id)))
      AND ${acl}
  ), nodes(page_id, node, position) AS (
    SELECT id, content, ARRAY[]::bigint[] FROM hosts
    WHERE content IS NOT NULL
    UNION ALL
    SELECT n.page_id, child.node, n.position || child.ordinal FROM nodes n
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(n.node -> 'content') = 'array'
      THEN n.node -> 'content' ELSE '[]' END) WITH ORDINALITY AS child(node, ordinal)
  ), blocks AS (
    SELECT page_id, CASE
      WHEN node #>> '{attrs,databaseId}' IS NULL THEN page_id
      WHEN node #>> '{attrs,databaseId}' ~* '^[a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12}$'
        THEN (node #>> '{attrs,databaseId}')::uuid END AS block_id,
      NULLIF(btrim(node #>> '{attrs,heading}'), '') AS heading,
      initcap(node #>> '{attrs,layout}') AS layout, position
    FROM nodes WHERE node ->> 'type' = 'subpages' AND node #>> '{attrs,layout}' IN ('table', 'board')
    UNION ALL
    SELECT id, id, NULL, 'Table', ARRAY[]::bigint[] FROM hosts WHERE content IS NULL
  ), distinct_blocks AS (
    SELECT DISTINCT ON (page_id, block_id) * FROM blocks WHERE block_id IS NOT NULL
    ORDER BY page_id, block_id, position
  ), model_tables AS (
    SELECT b.page_id, b.block_id, h.space_id, coalesce(nullif(h.title, ''), 'Untitled') ||
      CASE WHEN b.heading IS NOT NULL THEN ' / ' || b.heading
        WHEN count(*) OVER (PARTITION BY b.page_id) > 1 THEN
          ' / ' || b.layout || ' ' || row_number() OVER (PARTITION BY b.page_id ORDER BY b.position, b.block_id)
        ELSE '' END AS label
    FROM distinct_blocks b JOIN hosts h ON h.id = b.page_id
  )`;
}

export async function visibleModelTables(
  db: KyselyDB,
  user: User,
  acl: PageAcl,
) {
  return (
    await sql<{ pageId: string; blockId: string; label: string }>`
    ${modelTablesQuery(user, acl)}, labels AS (
      SELECT t.*, s.slug, count(*) OVER (PARTITION BY lower(t.label)) AS collisions,
        count(*) OVER (PARTITION BY t.space_id, lower(t.label)) AS in_space,
        row_number() OVER (PARTITION BY t.page_id, lower(t.label) ORDER BY t.block_id) AS ordinal,
        count(*) OVER (PARTITION BY t.page_id, lower(t.label)) AS in_page,
        h.slug_id
      FROM model_tables t JOIN spaces s ON s.id = t.space_id JOIN hosts h ON h.id = t.page_id
    )
    SELECT page_id, block_id, label || CASE WHEN collisions = 1 THEN '' ELSE
      ' (' || slug || CASE WHEN in_space > 1 THEN ' / ' || slug_id ELSE '' END ||
      CASE WHEN in_page > 1 THEN ' / ' || ordinal ELSE '' END || ')' END AS label
    FROM labels ORDER BY lower(label), slug, page_id, block_id`.execute(db)
  ).rows;
}

export async function assertModelTable(
  db: KyselyDB,
  user: User,
  pageId: string,
  blockId: string,
  acl: PageAcl,
) {
  const { rows } = await sql`${modelTablesQuery(user, acl, [pageId])}
    SELECT 1 FROM model_tables WHERE block_id = ${blockId}`.execute(db);
  if (!rows.length) throw new NotFoundException();
}

export async function visibleModelFields(
  db: KyselyDB,
  user: User,
  pageId: string,
  blockId: string,
  acl: PageAcl,
) {
  const { rows } = await sql<{
    id: string;
    name: string;
    kind: PropertyKind;
  }>`${modelTablesQuery(user, acl, [pageId])}
    SELECT p.id, p.name, p.kind FROM model_tables t
    LEFT JOIN team_database_properties p ON (p.database_id, p.block_id) = (t.page_id, t.block_id)
    WHERE t.block_id = ${blockId} ORDER BY p.created_at, p.id`.execute(db);
  if (!rows.length) throw new NotFoundException();
  const id = blockId.toLowerCase();
  const primary = rows.find((p) => p.id === id) ?? pageTitleProperty(id);
  return [
    { id, name: primary.name, kind: primary.kind },
    ...rows.filter((p) => p.id && p.id !== id),
  ];
}

export function modelRecordsQuery(
  user: User,
  acl: PageAcl,
  filter: RawBuilder<unknown>,
) {
  return sql`SELECT pages.id, coalesce(nullif(pages.title, ''), 'Untitled') AS title,
    pages.slug_id, s.slug AS space_slug, t.page_id, t.block_id
    FROM pages JOIN model_tables t ON t.page_id = pages.parent_page_id AND t.space_id = pages.space_id
      AND t.block_id = coalesce(pages.team_database_id, pages.parent_page_id)
    JOIN spaces s ON s.id = pages.space_id
    WHERE pages.workspace_id = ${user.workspaceId} AND pages.deleted_at IS NULL AND ${filter} AND ${acl}`;
}

export async function visibleModelTargets(
  db: KyselyDB,
  user: User,
  pageId: string,
  blockId: string,
  ids: string[],
  acl: PageAcl,
): Promise<ModelRecord[]> {
  if (!ids.length) return [];
  return (
    await sql<ModelRecord>`${modelTablesQuery(user, acl, [pageId])},
    records AS (${modelRecordsQuery(user, acl, sql`t.block_id = ${blockId} AND pages.id = ANY(${ids}::uuid[])`)})
    SELECT id, title, slug_id, space_slug FROM records`.execute(db)
  ).rows;
}

export async function searchModelRecords(
  db: KyselyDB,
  user: User,
  pageId: string,
  blockId: string,
  search: string,
  acl: PageAcl,
) {
  return (
    await sql<ModelRecord>`${modelTablesQuery(user, acl, [pageId])},
    records AS (${modelRecordsQuery(user, acl, sql`t.block_id = ${blockId}`)})
    SELECT id, title, slug_id, space_slug FROM records
    WHERE strpos(lower(title), lower(${search})) > 0 ORDER BY lower(title), id LIMIT 50`.execute(
      db,
    )
  ).rows;
}
