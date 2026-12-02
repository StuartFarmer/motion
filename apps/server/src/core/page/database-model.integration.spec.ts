import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import type { User } from '@docmost/db/types/entity.types';
import type { PropertyKind, PropertySettings } from '@docmost/editor-ext';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { up as addProperties } from '../../database/migrations/20261130T090000-team-database-properties';
import { up as scopeBlocks } from '../../database/migrations/20261130T111000-scope-inline-databases';
import { up as addSettings } from '../../database/migrations/20261130T143000-team-property-settings';
import { TeamDatabaseController } from './team-database.controller';
import { copyDatabaseRecords } from './services/copy-database-records';
import { PageService } from './services/page.service';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';

const url = process.env.TEAM_DATABASE_TEST_DATABASE_URL;
(url ? describe : describe.skip)('linked wiki tables in PostgreSQL', () => {
  it('distinguishes existing full-page tables in the sidebar without returning document bodies', async () => {
    const db = new Kysely<any>({
      dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
      plugins: [new CamelCasePlugin()],
    });
    try {
      await sql`CREATE TEMP TABLE pages (id uuid PRIMARY KEY, parent_page_id uuid,
        space_id uuid, creator_id uuid, title text, slug_id text, icon text, cover_photo text,
        position text, is_base boolean, record_status text, updated_at timestamptz,
        deleted_at timestamptz, content jsonb)`.execute(db);
      const spaceId = randomUUID();
      const paragraph = { type: 'paragraph' };
      const block = (layout: string, fullPage?: boolean) => ({
        type: 'subpages',
        attrs: { layout, fullPage },
      });
      const documents = [
        null,
        [block('table')],
        [{ type: 'blockquote', content: [block('table', true)] }],
        [paragraph, block('table', true)],
        [block('board', true)],
      ];
      for (const [i, content] of documents.entries()) {
        await db
          .insertInto('pages')
          .values({
            id: randomUUID(),
            spaceId,
            position: String(i),
            icon: '▦',
            content: content
              ? sql`${JSON.stringify({ type: 'doc', content })}::text::jsonb`
              : null,
          })
          .execute();
      }
      const service: PageService = Object.assign(
        Object.create(PageService.prototype),
        {
          db,
          pageRepo: new PageRepo(db, null, null, null),
        },
      );
      const { items } = await service.getSidebarPages(
        spaceId,
        new PaginationOptions(),
      );
      expect(items.map((page) => page.isFullPageTable)).toEqual([
        false,
        false,
        false,
        true,
        true,
      ]);
      for (const page of items) expect(page).not.toHaveProperty('content');
    } finally {
      await db.destroy();
    }
  });

  it('resolves and copies only readable records while retaining hidden links on ordinary edits', async () => {
    const db = new Kysely<any>({
      dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
      plugins: [new CamelCasePlugin()],
    });
    try {
      await sql`CREATE TEMP TABLE pages (id uuid PRIMARY KEY, parent_page_id uuid,
        space_id uuid, workspace_id uuid, title text, slug_id text, content jsonb,
        deleted_at timestamptz, updated_at timestamptz, last_updated_by_id uuid)`.execute(
        db,
      );
      await sql`SET search_path TO pg_temp`.execute(db);
      await addProperties(db);
      await scopeBlocks(db);
      await addSettings(db);
      await sql`CREATE TEMP TABLE spaces (id uuid PRIMARY KEY, workspace_id uuid, slug text, name text, deleted_at timestamptz, archived_at timestamptz)`.execute(
        db,
      );
      await sql`CREATE TEMP TABLE effective_space_members (space_id uuid, user_id uuid, role text)`.execute(
        db,
      );
      await sql`CREATE TEMP TABLE page_access (id uuid PRIMARY KEY, page_id uuid)`.execute(
        db,
      );
      await sql`CREATE TEMP TABLE page_permissions (page_access_id uuid, user_id uuid, group_id uuid)`.execute(
        db,
      );
      await sql`CREATE TEMP TABLE group_users (group_id uuid, user_id uuid)`.execute(
        db,
      );
      const workspaceId = randomUUID();
      const planner = { id: randomUUID(), workspaceId } as User;
      const guest = { id: randomUUID(), workspaceId } as User;
      const projects = randomUUID(),
        programs = randomUUID(),
        block = randomUUID();
      const sourceSpace = randomUUID(),
        targetSpace = randomUUID();
      for (const [id, slug] of [
        [sourceSpace, 'projects'],
        [targetSpace, 'funding'],
      ]) {
        await db
          .insertInto('spaces')
          .values({ id, workspaceId, slug, name: slug })
          .execute();
        await db
          .insertInto('effectiveSpaceMembers')
          .values(
            [planner, guest].map((u) => ({
              spaceId: id,
              userId: u.id,
              role: 'writer',
            })),
          )
          .execute();
      }
      const makeTable = async (
        id: string,
        spaceId: string,
        title: string,
        databaseId?: string,
      ) =>
        db
          .insertInto('pages')
          .values({
            id,
            workspaceId,
            spaceId,
            title,
            slugId: id,
            content: sql`${JSON.stringify({
              type: 'doc',
              content: [
                { type: 'subpages', attrs: { layout: 'table', databaseId } },
              ],
            })}::text::jsonb`,
          })
          .execute();
      await makeTable(projects, sourceSpace, 'Projects', block);
      await makeTable(programs, targetSpace, 'Programs');
      const record = async (
        parentPageId: string,
        spaceId: string,
        title: string,
        teamDatabaseId?: string,
      ) => {
        const id = randomUUID();
        await db
          .insertInto('pages')
          .values({
            id,
            parentPageId,
            spaceId,
            title,
            slugId: id,
            workspaceId,
            teamDatabaseId,
          })
          .execute();
        return id;
      };
      const project = await record(
        projects,
        sourceSpace,
        'Wiki migration',
        block,
      );
      const publicGrant = await record(programs, targetSpace, 'City grant');
      const privateGrant = await record(
        programs,
        targetSpace,
        'Restricted grant',
      );
      const restriction = randomUUID();
      await db
        .insertInto('pageAccess')
        .values({ id: restriction, pageId: privateGrant })
        .execute();
      await db
        .insertInto('pagePermissions')
        .values({ pageAccessId: restriction, userId: planner.id })
        .execute();
      const pageRepo = {
        findById: (id: string, { trx = db } = {}) =>
          trx
            .selectFrom('pages')
            .selectAll()
            .where('id', '=', id)
            .executeTakeFirst(),
      };
      const permissions = new PagePermissionRepo(db, null);
      const controller = new TeamDatabaseController(
        db,
        pageRepo as any,
        permissions,
        { validateCanEdit: jest.fn(), validateCanView: jest.fn() } as any,
      );
      const source = { pageId: projects, blockId: block },
        target = { pageId: programs, blockId: programs };
      const field = async (
        scope: typeof source,
        name: string,
        kind: PropertyKind,
        settings: PropertySettings = {},
      ) => {
        await controller.save(
          { ...scope, name, kind, options: [], settings },
          planner,
        );
        return (await controller.read(scope, planner)).properties.find(
          (p) => p.name === name,
        )!;
      };
      const grant = await field(target, 'Award', 'number');
      for (const [id, value] of [
        [publicGrant, 100],
        [privateGrant, 800],
      ] as const) {
        await controller.setCell(
          {
            ...target,
            id: grant.id,
            revision: grant.revision,
            recordId: id,
            value,
            previous: null,
          },
          planner,
        );
      }
      const link = await field(source, 'Programs', 'relation', {
        targetPageId: programs,
        targetBlockId: programs,
      });
      const lookup = await field(source, 'Program names', 'lookup', {
        relationPropertyId: link.id,
        targetPropertyId: programs,
      });
      const total = await field(source, 'Total awards', 'rollup', {
        relationPropertyId: link.id,
        targetPropertyId: grant.id,
        operation: 'sum',
      });
      const count = await field(source, 'Program count', 'rollup', {
        relationPropertyId: link.id,
        operation: 'count',
      });
      const edit = {
        ...source,
        id: link.id,
        revision: link.revision,
        recordId: project,
      };
      // A board initial value cannot bypass the relation editor's target access checks.
      const pages: PageService = Object.assign(
        Object.create(PageService.prototype),
        { db, pageRepo },
      );
      await expect(
        pages.create(guest.id, workspaceId, {
          spaceId: sourceSpace,
          parentPageId: projects,
          teamDatabaseId: block,
          initialCell: {
            id: link.id,
            revision: link.revision,
            value: [privateGrant],
          },
        }),
      ).rejects.toThrow(/linked records/i);
      await controller.setCell(
        { ...edit, previous: null, value: [publicGrant, privateGrant] },
        planner,
      );
      const results = async (u: User) => {
        const result = await controller.read(source, u);
        return Object.fromEntries(
          result.cells
            .filter((c) => c.recordId === project)
            .map((c) => [c.propertyId, c.value]),
        );
      };
      expect(await results(planner)).toMatchObject({
        [total.id]: 900,
        [count.id]: 2,
      });
      expect(await results(guest)).toMatchObject({
        [link.id]: [publicGrant],
        [lookup.id]: ['City grant'],
        [total.id]: 100,
        [count.id]: 1,
      });
      expect(
        JSON.stringify(await controller.read(source, guest)),
      ).not.toContain(privateGrant);
      await controller.setCell(
        {
          ...target,
          id: grant.id,
          revision: grant.revision,
          recordId: publicGrant,
          previous: 100,
          value: 150,
        },
        planner,
      );
      expect((await results(guest))[total.id]).toBe(150);
      await expect(
        controller.setCell(
          {
            ...edit,
            id: total.id,
            revision: total.revision,
            previous: 150,
            value: 300,
          },
          planner,
        ),
      ).rejects.toThrow();
      await expect(
        controller.setCell(
          { ...edit, previous: [publicGrant], value: [privateGrant] },
          guest,
        ),
      ).rejects.toThrow();
      await expect(
        controller.remove(
          { ...target, id: grant.id, revision: grant.revision },
          planner,
        ),
      ).rejects.toThrow();
      await controller.setCell(
        { ...edit, previous: [publicGrant], value: [] },
        guest,
      );
      expect((await results(planner))[link.id]).toEqual([privateGrant]);
      await controller.setCell(
        {
          ...edit,
          previous: [privateGrant],
          value: [publicGrant, privateGrant],
        },
        planner,
      );

      const targetSettings = {
        targetPageId: programs,
        targetBlockId: programs,
      };
      const linkSchema = { ...source, ...link, kind: 'relation' as const };
      await expect(
        controller.save(
          { ...linkSchema, settings: { ...targetSettings, relationLimit: 1 } },
          guest,
        ),
      ).rejects.toThrow(/Existing cells/);
      await expect(
        controller.save(
          {
            ...linkSchema,
            settings: { targetPageId: projects, targetBlockId: block },
          },
          planner,
        ),
      ).rejects.toThrow(/dependent columns/);
      await expect(
        field(source, 'Invalid count', 'rollup', {
          relationPropertyId: lookup.id,
          operation: 'count',
        }),
      ).rejects.toThrow(/relation from this table/);
      await expect(
        field(source, 'Invalid total', 'rollup', {
          relationPropertyId: link.id,
          targetPropertyId: programs,
          operation: 'sum',
        }),
      ).rejects.toThrow(/compatible field/);
      expect(
        (
          await controller.typeOptions(
            { ...target, id: grant.id, revision: grant.revision },
            planner,
          )
        ).kinds,
      ).toEqual(['number']);

      const single = await field(source, 'Lead program', 'relation', {
        ...targetSettings,
        relationLimit: 1,
      });
      const singleCell = { ...edit, id: single.id, revision: single.revision };
      await controller.setCell(
        { ...singleCell, previous: null, value: [privateGrant] },
        planner,
      );
      await expect(
        controller.setCell(
          { ...singleCell, previous: null, value: [publicGrant] },
          guest,
        ),
      ).rejects.toThrow(/relation limit/);
      expect((await results(planner))[single.id]).toEqual([privateGrant]);
      await expect(
        controller.save(
          {
            ...source,
            ...single,
            settings: { targetPageId: projects, targetBlockId: block },
          },
          planner,
        ),
      ).rejects.toThrow(/Existing cells/);
      await db
        .updateTable('pages')
        .set({ deletedAt: new Date() })
        .where('id', '=', privateGrant)
        .execute();
      await controller.setCell(
        { ...singleCell, previous: null, value: [publicGrant] },
        guest,
      );
      await db
        .updateTable('pages')
        .set({ deletedAt: null })
        .where('id', '=', privateGrant)
        .execute();
      expect((await results(planner))[single.id]).toEqual([publicGrant]);
      await controller.remove(
        { ...source, id: single.id, revision: single.revision },
        planner,
      );

      const tags = await field(source, 'Tags', 'multi-select');
      await controller.setCell(
        {
          ...edit,
          id: tags.id,
          revision: tags.revision,
          previous: null,
          value: [privateGrant],
          addChoices: true,
        },
        guest,
      );
      await expect(
        controller.save(
          {
            ...source,
            id: tags.id,
            revision: tags.revision + 1,
            name: tags.name,
            options: [],
            kind: 'relation',
            settings: targetSettings,
          },
          guest,
        ),
      ).rejects.toThrow(/Existing cells/);
      await controller.remove(
        { ...source, id: tags.id, revision: tags.revision + 1 },
        guest,
      );

      const self = await field(source, 'Related projects', 'relation', {
        targetPageId: projects,
        targetBlockId: block,
      });
      await expect(
        field(source, 'Nested lookup', 'lookup', {
          relationPropertyId: self.id,
          targetPropertyId: lookup.id,
        }),
      ).rejects.toThrow(/compatible field/);
      await controller.remove(
        { ...source, id: self.id, revision: self.revision },
        planner,
      );

      const copiedSource = randomUUID(),
        copiedTarget = randomUUID();
      await makeTable(copiedSource, sourceSpace, 'Projects copy', block);
      await makeTable(copiedTarget, targetSpace, 'Programs copy');
      const copiedProject = await record(
        copiedSource,
        sourceSpace,
        'Wiki migration copy',
        block,
      );
      const copiedGrant = await record(
        copiedTarget,
        targetSpace,
        'City grant copy',
      );
      const copies = new Map([
        [projects, copiedSource],
        [programs, copiedTarget],
        [project, copiedProject],
        [publicGrant, copiedGrant],
      ]);
      await db
        .transaction()
        .execute((trx) =>
          copyDatabaseRecords(
            trx,
            copies,
            guest,
            permissions.canUserAccessPageExpression(guest.id),
          ),
        );
      const copied = await controller.read(
        { pageId: copiedSource, blockId: block },
        planner,
      );
      expect(
        copied.properties.find((p) => p.id === link.id)?.settings,
      ).toMatchObject({
        targetPageId: copiedTarget,
        targetBlockId: copiedTarget,
      });
      expect(
        copied.properties.find((p) => p.id === lookup.id)?.settings,
      ).toMatchObject({ targetPropertyId: copiedTarget });
      expect(copied.cells).toEqual(
        expect.arrayContaining([
          {
            recordId: copiedProject,
            propertyId: link.id,
            value: [copiedGrant],
          },
          {
            recordId: copiedProject,
            propertyId: lookup.id,
            value: ['City grant copy'],
          },
          { recordId: copiedProject, propertyId: total.id, value: 150 },
        ]),
      );
      await db
        .deleteFrom('effectiveSpaceMembers')
        .where('spaceId', '=', targetSpace)
        .where('userId', '=', guest.id)
        .execute();
      const revoked = await controller.read(source, guest);
      expect(JSON.stringify(revoked)).not.toContain(publicGrant);
      expect(JSON.stringify(revoked)).not.toContain('City grant');

      // Removing an inline table also retires its dependencies on other tables.
      await db
        .updateTable('pages')
        .set({ content: sql`'{"type":"doc","content":[]}'::jsonb` })
        .where('id', '=', projects)
        .execute();
      await expect(
        field(source, 'Removed table', 'relation', {
          targetPageId: programs,
          targetBlockId: programs,
        }),
      ).rejects.toThrow(/not found/i);
      await controller.remove(
        { ...target, id: grant.id, revision: grant.revision },
        planner,
      );
    } finally {
      await db.destroy();
    }
  });
});
