import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { KyselyTransaction } from '@docmost/db/types/kysely.types';
import { User } from '@docmost/db/types/entity.types';
import { UserRole } from '../../common/helpers/types/permission';

// Serialize authority changes on the parent row, including invitations and new spaces.
export async function requireProjectManager(
  trx: KyselyTransaction,
  actor: User,
  projectId: string,
) {
  const project = await trx
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .where('workspaceId', '=', actor.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (!project) throw new NotFoundException('Project not found');
  if (actor.role === UserRole.OWNER) return;
  const manager = await trx
    .selectFrom('projectMembers')
    .select('role')
    .where('projectId', '=', projectId)
    .where('userId', '=', actor.id)
    .where('role', '=', 'admin')
    .executeTakeFirst();
  if (!manager) throw new ForbiddenException();
}

export async function requireSpaceManager(
  trx: KyselyTransaction,
  actor: User,
  spaceId: string,
) {
  const space = await trx
    .selectFrom('spaces')
    .select(['id', 'projectId', 'inheritProjectAccess', 'archivedAt'])
    .where('id', '=', spaceId)
    .where('workspaceId', '=', actor.workspaceId)
    .where('projectId', 'is not', null)
    .where('deletedAt', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (!space) throw new NotFoundException('Space not found');
  const grant = await trx
    .selectFrom('effectiveSpaceMembers')
    .select('role')
    .where('spaceId', '=', spaceId)
    .where('userId', '=', actor.id)
    .executeTakeFirst();
  if (!grant) throw new NotFoundException('Space not found');
  if (grant.role !== 'admin') throw new ForbiddenException();
  return space;
}
