import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import { up as migrateProjects } from '../../database/migrations/20261201T090000-project-access';
import { up as designateOwner } from '../../database/migrations/20261201T235958-project-owner';
import { User } from '@docmost/db/types/entity.types';
import { ProjectService } from './project.service';

const url = process.env.TEAM_DATABASE_TEST_DATABASE_URL;

(url ? describe : describe.skip)(
  'project invitations and effective access in PostgreSQL',
  () => {
    it('isolates sibling spaces, respects overrides, and revokes inherited access', async () => {
      const db = new Kysely<any>({
        dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
        plugins: [new CamelCasePlugin()],
      });
      const schema = 'project_test_' + randomUUID().replace(/-/g, '');
      const workspaceId = randomUUID();
      const owner = { id: randomUUID(), workspaceId, role: 'owner' } as User;
      const guest = { id: randomUUID(), workspaceId, role: 'member' } as User;
      const outsider = {
        id: randomUUID(),
        workspaceId,
        role: 'member',
      } as User;
      const collab = { recheckAccess: jest.fn() };
      const ws = {
        removeUsersWithoutSpaceAccess: jest.fn(),
        emitToUsers: jest.fn(),
      };
      const service = new ProjectService(db, collab as any, ws as any);
      try {
        await db.schema.createSchema(schema).execute();
        await sql`SET search_path TO ${sql.id(schema)}, public`.execute(db);
        const tables = [
          'CREATE FUNCTION gen_uuid_v7() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid() $$',
          'CREATE TABLE workspaces (id uuid PRIMARY KEY)',
          'CREATE TABLE users (id uuid PRIMARY KEY, workspace_id uuid, name text, email text, role text, deleted_at timestamptz, created_at timestamptz DEFAULT now(), deactivated_at timestamptz)',
          'CREATE TABLE spaces (id uuid PRIMARY KEY, workspace_id uuid, name text, slug text, logo text, is_personal boolean DEFAULT false, deleted_at timestamptz, archived_at timestamptz)',
          'CREATE TABLE space_members (space_id uuid, user_id uuid, group_id uuid, role text)',
          'CREATE TABLE group_users (group_id uuid, user_id uuid)',
          'CREATE TABLE workspace_invitations (role text)',
        ];
        for (const ddl of tables) await sql.raw(ddl).execute(db);
        await db.insertInto('workspaces').values({ id: workspaceId }).execute();
        await db.insertInto('users').values([owner, guest, outsider]).execute();
        const legacy = randomUUID();
        await db
          .insertInto('spaces')
          .values({ id: legacy, workspaceId, name: 'General' })
          .execute();
        await db
          .insertInto('spaceMembers')
          .values({ spaceId: legacy, userId: owner.id, role: 'admin' })
          .execute();
        await migrateProjects(db);
        const secondOwner = {
          id: randomUUID(),
          workspaceId,
          role: 'owner',
        } as User;
        await db
          .insertInto('users')
          .values({ ...secondOwner, createdAt: new Date('2100-01-01') })
          .execute();
        await designateOwner(db);
        await expect(
          service.create(secondOwner, { name: 'Another project' }),
        ).rejects.toThrow();

        const visible = async (user: User) =>
          (await service.list(user)).projects.flatMap((p) =>
            p.spaces.map((s) => s.id),
          );
        expect(await visible(owner)).toEqual([legacy]);
        expect(await visible(guest)).toEqual([]);
        await expect(
          service.create(guest, { name: 'Other' }),
        ).rejects.toThrow();
        const project = await service.create(owner, {
          name: 'Casa Dilauro',
          description: 'Internal',
        });
        const funding = randomUUID(),
          projects = randomUUID(),
          privateSpace = randomUUID();
        await db
          .insertInto('spaces')
          .values(
            [
              {
                id: funding,
                name: 'Funding Options',
                inheritProjectAccess: true,
              },
              { id: projects, name: 'Projects', inheritProjectAccess: true },
              {
                id: privateSpace,
                name: 'Private',
                inheritProjectAccess: false,
              },
            ].map((s) => ({ ...s, projectId: project.id, workspaceId })),
          )
          .execute();
        await db
          .insertInto('spaceMembers')
          .values([
            { spaceId: privateSpace, userId: owner.id, role: 'admin' },
            { spaceId: projects, userId: owner.id, role: 'admin' },
            { spaceId: funding, userId: guest.id, role: 'reader' },
          ])
          .execute();
        const [parent] = (await service.list(guest)).projects;
        expect(parent).toMatchObject({
          name: 'Casa Dilauro',
          description: null,
          role: null,
          canManage: false,
        });
        expect(await visible(guest)).toEqual([funding]);
        expect(await visible(outsider)).toEqual([]);
        await expect(service.members(guest, project.id)).rejects.toThrow();
        await expect(service.spaceAccess(guest, projects)).rejects.toThrow();
        await db
          .insertInto('projectMembers')
          .values({ projectId: project.id, userId: guest.id, role: 'writer' })
          .execute();
        expect((await visible(guest)).sort()).toEqual(
          [funding, projects].sort(),
        );
        await service.setSpaceAccess(owner, {
          spaceId: projects,
          userId: guest.id,
          role: 'reader',
        });
        expect(
          (await service.spaceAccess(owner, projects)).members.find(
            (m) => m.id === guest.id,
          ),
        ).toMatchObject({
          role: 'reader',
          overrideRole: 'reader',
          inheritedRole: 'writer',
        });
        await service.setSpaceAccess(owner, {
          spaceId: projects,
          userId: guest.id,
          role: 'none',
        });
        expect(await visible(guest)).toEqual([funding]);
        await service.setSpaceAccess(owner, {
          spaceId: projects,
          userId: guest.id,
          role: null,
        });
        expect(await visible(guest)).toContain(projects);
        await service.updateSpace(owner, {
          spaceId: projects,
          inheritProjectAccess: false,
        });
        expect(await visible(guest)).toEqual([funding]);
        await service.updateSpace(owner, {
          spaceId: projects,
          inheritProjectAccess: true,
        });
        await service.setMember(owner, {
          projectId: project.id,
          userId: guest.id,
          role: 'admin',
        });
        await expect(
          service.create(guest, { name: 'Still forbidden' }),
        ).rejects.toThrow();
        await expect(
          service.spaceAccess(guest, privateSpace),
        ).rejects.toThrow();
        await service.setMember(owner, {
          projectId: project.id,
          userId: guest.id,
          role: null,
        });
        expect(await visible(guest)).toEqual([funding]);
        expect(collab.recheckAccess).toHaveBeenCalledWith({
          userIds: [guest.id],
        });
        expect(ws.removeUsersWithoutSpaceAccess).toHaveBeenCalledWith(
          [guest.id],
          expect.arrayContaining([projects]),
        );
      } finally {
        try {
          await db.schema.dropSchema(schema).ifExists().cascade().execute();
        } finally {
          await db.destroy();
        }
      }
    });
  },
);
