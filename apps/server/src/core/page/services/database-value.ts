import { BadRequestException } from '@nestjs/common';
import { acceptsPropertyValue, type RecordProperty } from '@docmost/editor-ext';
import type { KyselyTransaction } from '@docmost/db/types/kysely.types';
import { sql } from 'kysely';

export async function validateWorkspaceMembers(
  trx: KyselyTransaction,
  workspaceId: string,
  ids: string[],
) {
  if (!ids.length) return;
  const { rows } =
    await sql`SELECT id FROM users WHERE workspace_id = ${workspaceId}
    AND id = ANY(${ids}::uuid[]) AND deleted_at IS NULL AND deactivated_at IS NULL FOR SHARE`.execute(
      trx,
    );
  if (rows.length !== ids.length)
    throw new BadRequestException('Choose active members of this workspace');
}

export async function validateDatabaseValue(
  trx: KyselyTransaction,
  workspaceId: string,
  property: RecordProperty,
  value: unknown,
) {
  if (!acceptsPropertyValue(property, value))
    throw new BadRequestException('Invalid value for this column');
  if (property.kind === 'person' && Array.isArray(value))
    await validateWorkspaceMembers(trx, workspaceId, value);
}
