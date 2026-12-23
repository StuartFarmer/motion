import { BadRequestException } from '@nestjs/common';
import {
  acceptsPropertyValue,
  convertPropertyValue,
  isLookupTarget,
  isModelProperty,
  type ModelSettings,
  type PropertyDefinition,
  type PropertyKind,
  type PropertyValue,
  type RecordProperty,
} from '@docmost/editor-ext';
import type { KyselyTransaction } from '@docmost/db/types/kysely.types';
import { sql } from 'kysely';
import { tableBlockPath } from './database-model';

// Dependencies can cross pages. Serialize schema edits and copies within their workspace.
export function lockModelSchema(trx: KyselyTransaction, workspaceId: string) {
  return sql`SELECT pg_advisory_xact_lock(hashtextextended('team_database_properties:' || ${workspaceId}::text, 0))`.execute(
    trx,
  );
}

// Keep restricted links during an edit, but free capacity when a record leaves its table.
export async function activeRelationIds(
  trx: KyselyTransaction,
  workspaceId: string,
  settings: ModelSettings,
  ids: string[],
) {
  if (!ids.length) return new Set<string>();
  const { rows } = await sql<{ id: string }>`
    SELECT r.id FROM pages r JOIN pages host ON host.id = r.parent_page_id AND host.space_id = r.space_id
    WHERE host.id = ${settings.targetPageId} AND host.workspace_id = ${workspaceId}
      AND r.workspace_id = host.workspace_id AND coalesce(r.team_database_id, r.parent_page_id) = ${settings.targetBlockId}
      AND host.deleted_at IS NULL AND r.deleted_at IS NULL AND r.id = ANY(${ids}::uuid[])`.execute(
    trx,
  );
  return new Set(rows.map(({ id }) => id));
}

export async function modelDependents(
  trx: KyselyTransaction,
  pageId: string,
  blockId: string,
  propertyId: string,
) {
  const { rows } = await sql<{ kind: 'relation' | 'lookup' | 'rollup' }>`
    SELECT 'relation' AS kind FROM team_database_properties
    WHERE database_id = ${pageId} AND block_id = ${blockId} AND kind IN ('lookup','rollup')
      AND settings->>'relationPropertyId' = ${propertyId}
    UNION
    SELECT c.kind FROM team_database_properties r
    JOIN pages host ON host.id = r.database_id AND host.deleted_at IS NULL
    JOIN team_database_properties c ON c.database_id = r.database_id AND c.block_id = r.block_id
      AND c.settings->>'relationPropertyId' = r.id::text
    WHERE r.kind = 'relation' AND r.settings->>'targetPageId' = ${pageId}
      AND r.settings->>'targetBlockId' = ${blockId} AND c.kind IN ('lookup','rollup')
      AND c.settings->>'targetPropertyId' = ${propertyId}
      AND ((host.content IS NULL AND r.block_id = host.id) OR EXISTS (
        SELECT 1 FROM jsonb_path_query(host.content, ${tableBlockPath}) AS b(node)
        WHERE coalesce(lower(b.node #>> '{attrs,databaseId}'), host.id::text) = r.block_id::text
      ))`.execute(trx);
  return rows.map(({ kind }) => kind);
}

export function dependentsAcceptKind(
  dependents: Awaited<ReturnType<typeof modelDependents>>,
  kind: PropertyKind,
) {
  return dependents.every((dependent) => {
    if (dependent === 'relation') return kind === 'relation';
    return dependent === 'lookup' ? isLookupTarget(kind) : kind === 'number';
  });
}

async function areWorkspaceMembers(
  trx: KyselyTransaction,
  workspaceId: string,
  ids: string[],
) {
  if (!ids.length) return true;
  const { rows } =
    await sql`SELECT id FROM users WHERE workspace_id = ${workspaceId}
    AND id = ANY(${ids}::uuid[]) AND deleted_at IS NULL AND deactivated_at IS NULL FOR SHARE`.execute(
      trx,
    );
  return rows.length === ids.length;
}

export async function columnAcceptsValues(
  trx: KyselyTransaction,
  workspaceId: string,
  from: PropertyKind,
  definition: PropertyDefinition,
  values: { value: PropertyValue }[],
) {
  if (
    from !== definition.kind &&
    (isModelProperty(from) || isModelProperty(definition.kind))
  )
    return values.length === 0;
  if (
    !values.every(({ value }) =>
      acceptsPropertyValue(
        definition,
        convertPropertyValue(from, definition.kind, value),
      ),
    )
  )
    return false;
  if (definition.kind !== 'person' || from === 'person') return true;
  const ids = new Set(
    values.flatMap(({ value }) => (Array.isArray(value) ? value : [])),
  );
  return areWorkspaceMembers(trx, workspaceId, [...ids]);
}

export async function validateDatabaseValue(
  trx: KyselyTransaction,
  workspaceId: string,
  property: RecordProperty,
  value: unknown,
) {
  if (!acceptsPropertyValue(property, value))
    throw new BadRequestException('Invalid value for this column');
  if (
    property.kind === 'person' &&
    Array.isArray(value) &&
    !(await areWorkspaceMembers(trx, workspaceId, value))
  )
    throw new BadRequestException('Choose active members of this workspace');
}
