import { BadRequestException } from '@nestjs/common';
import {
  acceptsPropertyValue,
  convertPropertyValue,
  type PropertyDefinition,
  type PropertyKind,
  type PropertyValue,
  type RecordProperty,
} from '@docmost/editor-ext';
import type { KyselyTransaction } from '@docmost/db/types/kysely.types';
import { sql } from 'kysely';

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
