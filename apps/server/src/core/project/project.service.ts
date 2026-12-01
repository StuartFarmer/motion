import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User } from '@docmost/db/types/entity.types';
import { UserRole } from '../../common/helpers/types/permission';
import { CollabAccessService } from '../../collaboration/services/collab-access.service';
import { WsService } from '../../ws/ws.service';
import {
  CreateProjectDto,
  ProjectMemberDto,
  SpaceInheritanceDto,
  SpaceOverrideDto,
} from './project.dto';

import { requireProjectManager, requireSpaceManager } from './project.access';

@Injectable()
export class ProjectService {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly collab: CollabAccessService,
    private readonly ws: WsService,
  ) {}

  async list(actor: User) {
    const owner = actor.role === UserRole.OWNER;
    const visibleSpaces = this.db
      .selectFrom('spaces')
      .innerJoin(
        'effectiveSpaceMembers as access',
        'access.spaceId',
        'spaces.id',
      )
      .where('access.userId', '=', actor.id)
      .where('spaces.workspaceId', '=', actor.workspaceId)
      .where('spaces.deletedAt', 'is', null)
      .where('spaces.archivedAt', 'is', null)
      .where('spaces.isPersonal', '=', false)
      .select([
        'spaces.id',
        'spaces.projectId',
        'spaces.name',
        'spaces.slug',
        'spaces.icon',
        'spaces.logo',
        'spaces.inheritProjectAccess',
        'access.role',
      ]);

    const rows = await this.db
      .with('visible', () => visibleSpaces)
      .selectFrom('projects')
      .leftJoin('projectMembers as pm', (j) =>
        j
          .onRef('pm.projectId', '=', 'projects.id')
          .on('pm.userId', '=', actor.id),
      )
      .select([
        'projects.id',
        'projects.name',
        'projects.description',
        'projects.icon',
        'pm.role',
      ])
      .select((eb) =>
        jsonArrayFrom(
          eb
            .selectFrom('visible')
            .selectAll()
            .whereRef('visible.projectId', '=', 'projects.id')
            .orderBy('visible.name')
            .orderBy('visible.id'),
        ).as('spaces'),
      )
      .where('projects.workspaceId', '=', actor.workspaceId)
      .$if(!owner, (q) =>
        q.where((eb) =>
          eb.or([
            eb('pm.userId', 'is not', null),
            eb.exists(
              eb
                .selectFrom('visible')
                .select('id')
                .whereRef('visible.projectId', '=', 'projects.id'),
            ),
          ]),
        ),
      )
      .orderBy('projects.name')
      .orderBy('projects.id')
      .execute();

    return {
      projects: rows.map((p) => ({
        ...p,
        description: owner || p.role ? p.description : null,
        canManage: owner || p.role === 'admin',
      })),
    };
  }

  async create(actor: User, dto: CreateProjectDto) {
    if (actor.role !== UserRole.OWNER)
      throw new ForbiddenException(
        'Only the deployment owner can create projects',
      );
    return this.db.transaction().execute(async (trx) => {
      const owner = await trx
        .selectFrom('workspaces')
        .select('id')
        .where('id', '=', actor.workspaceId)
        .where('projectOwnerId', '=', actor.id)
        .forShare()
        .executeTakeFirst();
      if (!owner)
        throw new ForbiddenException(
          'Only the deployment owner can create projects',
        );
      const project = await trx
        .insertInto('projects')
        .values({
          workspaceId: actor.workspaceId,
          name: dto.name,
          description: dto.description,
          icon: dto.icon,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('projectMembers')
        .values({ projectId: project.id, userId: actor.id, role: 'admin' })
        .execute();
      return project;
    });
  }

  async members(actor: User, projectId: string) {
    return this.db.transaction().execute(async (trx) => {
      await requireProjectManager(trx, actor, projectId);
      const members = await trx
        .selectFrom('projectMembers as pm')
        .innerJoin('users', 'users.id', 'pm.userId')
        .select(['users.id', 'users.name', 'users.email', 'pm.role'])
        .where('pm.projectId', '=', projectId)
        .where('users.workspaceId', '=', actor.workspaceId)
        .where('users.deletedAt', 'is', null)
        .orderBy('users.name')
        .orderBy('users.id')
        .execute();
      return { members };
    });
  }

  async setMember(actor: User, dto: ProjectMemberDto) {
    const spaces = await this.db.transaction().execute(async (trx) => {
      await requireProjectManager(trx, actor, dto.projectId);
      const member = await trx
        .selectFrom('projectMembers')
        .select('role')
        .where('projectId', '=', dto.projectId)
        .where('userId', '=', dto.userId)
        .forUpdate()
        .executeTakeFirst();
      if (!member) throw new NotFoundException('Project member not found');
      if (
        actor.role !== UserRole.OWNER &&
        (dto.role === 'admin' || member.role === 'admin')
      ) {
        throw new ForbiddenException(
          'Only a deployment owner can appoint or remove project administrators',
        );
      }
      if (dto.role === null) {
        await trx
          .deleteFrom('projectMembers')
          .where('projectId', '=', dto.projectId)
          .where('userId', '=', dto.userId)
          .execute();
      } else {
        await trx
          .updateTable('projectMembers')
          .set({ role: dto.role })
          .where('projectId', '=', dto.projectId)
          .where('userId', '=', dto.userId)
          .execute();
      }
      return trx
        .selectFrom('spaces')
        .select('id')
        .where('projectId', '=', dto.projectId)
        .where('inheritProjectAccess', '=', true)
        .execute();
    });
    await this.recheck(
      [dto.userId],
      spaces.map((s) => s.id),
    );
  }

  async spaceAccess(actor: User, spaceId: string) {
    return this.db.transaction().execute(async (trx) => {
      const space = await requireSpaceManager(trx, actor, spaceId);
      const rows = await trx
        .selectFrom('users as u')
        .leftJoin('effectiveSpaceMembers as a', (j) =>
          j.onRef('a.userId', '=', 'u.id').on('a.spaceId', '=', spaceId),
        )
        .leftJoin('spaceAccessOverrides as o', (j) =>
          j.onRef('o.userId', '=', 'u.id').on('o.spaceId', '=', spaceId),
        )
        .leftJoin('projectMembers as p', (j) =>
          j
            .onRef('p.userId', '=', 'u.id')
            .on('p.projectId', '=', space.projectId),
        )
        .select([
          'u.id',
          'u.name',
          'u.email',
          'a.role',
          'o.role as overrideRole',
          'p.role as projectRole',
        ])
        .where('u.workspaceId', '=', actor.workspaceId)
        .where('u.deletedAt', 'is', null)
        .where((eb) =>
          eb.or([
            eb('a.userId', 'is not', null),
            eb('o.userId', 'is not', null),
          ]),
        )
        .orderBy('u.name')
        .orderBy('u.id')
        .execute();
      return {
        members: rows.map(({ projectRole, ...member }) => ({
          ...member,
          inheritedRole:
            space.inheritProjectAccess && projectRole
              ? projectRole === 'admin'
                ? 'writer'
                : projectRole
              : null,
        })),
      };
    });
  }

  async setSpaceAccess(actor: User, dto: SpaceOverrideDto) {
    await this.db.transaction().execute(async (trx) => {
      await requireSpaceManager(trx, actor, dto.spaceId);
      const override = await trx
        .selectFrom('spaceAccessOverrides')
        .select('role')
        .where('spaceId', '=', dto.spaceId)
        .where('userId', '=', dto.userId)
        .executeTakeFirst();
      const access = await trx
        .selectFrom('effectiveSpaceMembers')
        .select('role')
        .where('spaceId', '=', dto.spaceId)
        .where('userId', '=', dto.userId)
        .executeTakeFirst();
      if (!override && !access)
        throw new NotFoundException('Space member not found');
      if (access?.role === 'admin' && dto.role !== null) {
        throw new BadRequestException(
          'Manage space administrators in the members list',
        );
      }
      if (dto.role === null) {
        await trx
          .deleteFrom('spaceAccessOverrides')
          .where('spaceId', '=', dto.spaceId)
          .where('userId', '=', dto.userId)
          .execute();
      } else {
        await trx
          .insertInto('spaceAccessOverrides')
          .values({ spaceId: dto.spaceId, userId: dto.userId, role: dto.role })
          .onConflict((oc) =>
            oc.columns(['spaceId', 'userId']).doUpdateSet({ role: dto.role }),
          )
          .execute();
      }
    });
    await this.recheck([dto.userId], [dto.spaceId]);
  }

  async updateSpace(actor: User, dto: SpaceInheritanceDto) {
    const affected = await this.db.transaction().execute(async (trx) => {
      const space = await requireSpaceManager(trx, actor, dto.spaceId);
      if (space.inheritProjectAccess === dto.inheritProjectAccess) return [];
      await trx
        .updateTable('spaces')
        .set({ inheritProjectAccess: dto.inheritProjectAccess })
        .where('id', '=', dto.spaceId)
        .execute();
      return trx
        .selectFrom('projectMembers')
        .select('userId')
        .where('projectId', '=', space.projectId)
        .execute();
    });
    await this.recheck(
      affected.map((row) => row.userId),
      [dto.spaceId],
    );
  }

  private async recheck(userIds: string[], spaceIds: string[]) {
    if (!userIds.length) return;
    await this.ws.removeUsersWithoutSpaceAccess(userIds, spaceIds);
    await this.collab.recheckAccess({ userIds });
    await this.ws.emitToUsers(userIds, { operation: 'spaceAccessChanged' });
  }
}
