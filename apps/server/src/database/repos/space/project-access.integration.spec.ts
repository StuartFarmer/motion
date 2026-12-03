import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import * as migration from '../../migrations/20261201T090000-project-access';
import { PagePermissionRepo } from '../page/page-permission.repo';
import { SpaceMemberRepo } from './space-member.repo';
import type { KyselyDB } from '../../types/kysely.types';

const url = process.env.PROJECT_TEST_DATABASE_URL;

(url ? describe : describe.skip)('project access in PostgreSQL', () => {
  it('preserves legacy grants and enforces scoped reads, overrides and revocations', async () => {
    const db = new Kysely<any>({
      dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
      plugins: [new CamelCasePlugin()],
    });
    try {
      await db.transaction().execute(async (trx) => {
        const schema = sql.id(
          'test_project_' + randomUUID().replaceAll('-', ''),
        );
        await sql`CREATE SCHEMA ${schema}`.execute(trx);
        await sql`SET LOCAL search_path TO ${schema}`.execute(trx);
        await sql`CREATE FUNCTION gen_uuid_v7() RETURNS uuid LANGUAGE sql AS 'SELECT gen_random_uuid()'`.execute(
          trx,
        );
        await sql`CREATE TABLE workspaces(id uuid PRIMARY KEY)`.execute(trx);
        await sql`CREATE TABLE users(id uuid PRIMARY KEY, workspace_id uuid, role text, deleted_at timestamptz)`.execute(
          trx,
        );
        await sql`CREATE TABLE spaces(id uuid PRIMARY KEY, workspace_id uuid, is_personal boolean DEFAULT false, deleted_at timestamptz)`.execute(
          trx,
        );
        await sql`CREATE TABLE workspace_invitations(role text)`.execute(trx);
        await sql`CREATE TABLE group_users(group_id uuid, user_id uuid)`.execute(
          trx,
        );
        await sql`CREATE TABLE space_members(space_id uuid, user_id uuid, group_id uuid, role text)`.execute(
          trx,
        );
        await sql`CREATE TABLE pages(id uuid PRIMARY KEY, space_id uuid, parent_page_id uuid)`.execute(
          trx,
        );
        await sql`CREATE TABLE page_access(id uuid PRIMARY KEY, page_id uuid)`.execute(
          trx,
        );
        await sql`CREATE TABLE page_permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), page_access_id uuid, user_id uuid, group_id uuid, role text)`.execute(
          trx,
        );

        const workspaceId = randomUUID();
        const owner = randomUUID();
        const member = randomUUID();
        const guest = randomUUID();
        const group = randomUUID();
        const shared = randomUUID();
        const privateSpace = randomUUID();
        const privatePage = randomUUID();
        const personal = randomUUID();
        const page = randomUUID();
        const access = randomUUID();
        await trx
          .insertInto('workspaces')
          .values({ id: workspaceId })
          .execute();
        await trx
          .insertInto('users')
          .values(
            [owner, member, guest].map((id) => ({
              id,
              workspaceId,
              role: id === owner ? 'owner' : 'member',
            })),
          )
          .execute();
        await trx
          .insertInto('spaces')
          .values(
            [shared, privateSpace, personal].map((id) => ({
              id,
              workspaceId,
              isPersonal: id === personal,
            })),
          )
          .execute();
        await trx
          .insertInto('spaceMembers')
          .values([
            { spaceId: shared, userId: member, role: 'reader' },
            { spaceId: shared, groupId: group, role: 'writer' },
          ])
          .execute();
        await trx
          .insertInto('groupUsers')
          .values({ groupId: group, userId: member })
          .execute();

        await migration.up(trx);
        await migration.down(trx);
        await migration.up(trx);
        const roles = new SpaceMemberRepo(
          trx as unknown as KyselyDB,
          null,
          null,
        );
        const pages = new PagePermissionRepo(trx as unknown as KyselyDB, null);
        const role = async (id: string) =>
          (await roles.getUserSpaceRoles(id, shared))?.[0]?.role;
        const canEdit = async (id: string) =>
          (await pages.canUserEditPage(id, page)).canEdit;
        expect(await role(member)).toBe('writer');
        expect(await roles.getUserSpaceIds(owner)).toEqual([]);
        expect(
          await trx
            .selectFrom('spaces')
            .select('projectId')
            .where('id', '=', personal)
            .executeTakeFirst(),
        ).toEqual({ projectId: null });

        await trx
          .insertInto('pages')
          .values([
            { id: page, spaceId: shared },
            { id: privatePage, spaceId: privateSpace },
          ])
          .execute();
        await trx
          .insertInto('pageAccess')
          .values({ id: access, pageId: page })
          .execute();
        await trx
          .insertInto('pagePermissions')
          .values(
            [member, guest].map((userId) => ({
              pageAccessId: access,
              userId,
              role: 'writer',
            })),
          )
          .execute();
        await trx
          .deleteFrom('groupUsers')
          .where('userId', '=', member)
          .execute();
        expect(await role(member)).toBe('reader');
        expect(await canEdit(member)).toBe(true);

        await trx
          .updateTable('users')
          .set({ isSpaceGuest: true })
          .where('id', '=', guest)
          .execute();
        await trx
          .insertInto('projectMembers')
          .values({ projectId: workspaceId, userId: guest, role: 'reader' })
          .execute();
        await trx
          .updateTable('spaces')
          .set({ inheritProjectAccess: true })
          .where('id', '=', shared)
          .execute();
        expect(await role(owner)).toBe('writer');
        expect(await role(guest)).toBe('reader');
        expect(await canEdit(guest)).toBe(false);
        expect(await roles.getUserSpaceIds(guest)).toEqual([shared]);
        expect(
          await pages.filterAccessiblePageIdsWithPermissions(
            [page, privatePage],
            guest,
          ),
        ).toEqual([{ id: page, canEdit: false }]);
        expect(
          await pages.filterAccessiblePageIds({
            userId: guest,
            pageIds: [page, privatePage],
          }),
        ).toEqual([page]);

        await trx
          .updateTable('projectMembers')
          .set({ role: 'writer' })
          .where('userId', '=', guest)
          .execute();
        expect(await canEdit(guest)).toBe(true);
        await trx
          .insertInto('spaceAccessOverrides')
          .values({ spaceId: shared, userId: guest, role: 'reader' })
          .execute();
        expect(await canEdit(guest)).toBe(false);
        await trx
          .updateTable('spaceAccessOverrides')
          .set({ role: 'none' })
          .where('userId', '=', guest)
          .execute();
        expect(await roles.getUserSpaceIds(guest)).toEqual([]);
        expect(
          await pages.getUserIdsWithPageAccess(page, [guest, member]),
        ).toEqual([member]);
        await trx
          .deleteFrom('spaceAccessOverrides')
          .where('userId', '=', guest)
          .execute();
        expect(await canEdit(guest)).toBe(true);

        await trx
          .insertInto('spaceAccessOverrides')
          .values({ spaceId: shared, userId: guest, role: 'writer' })
          .execute();
        await trx
          .deleteFrom('projectMembers')
          .where('userId', '=', guest)
          .execute();
        expect(await role(guest)).toBeUndefined();
        expect(await canEdit(guest)).toBe(false);
        await trx
          .insertInto('spaceMembers')
          .values({ spaceId: privateSpace, userId: guest, role: 'reader' })
          .execute();
        expect(await roles.getUserSpaceIds(guest)).toEqual([privateSpace]);
        expect(
          await pages.filterAccessiblePageIdsWithPermissions(
            [page, privatePage],
            guest,
          ),
        ).toEqual([{ id: privatePage, canEdit: false }]);
        expect(
          await pages.filterAccessiblePageIds({
            pageIds: [page],
            spaceId: shared,
            userId: guest,
          }),
        ).toEqual([]);
        await trx
          .updateTable('spaces')
          .set({ deletedAt: new Date() })
          .where('id', '=', shared)
          .execute();
        expect(await role(member)).toBeUndefined();
        await sql`DROP SCHEMA ${schema} CASCADE`.execute(trx);
      });
    } finally {
      await db.destroy();
    }
  });
});
