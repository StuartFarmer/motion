import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import type { User } from '@docmost/db/types/entity.types';
import type { RecordProperty } from '@docmost/editor-ext';
import {
  assertModelTable,
  searchModelRecords,
  visibleModelFields,
  visibleModelTables,
  visibleModelTargets,
} from './database-model';
import { TeamDatabaseController } from '../team-database.controller';
import { resolveModelCells } from './database-model-cells';

const json = (value: unknown) => sql`${JSON.stringify(value)}::text::jsonb`;
const url = process.env.TEAM_DATABASE_TEST_DATABASE_URL;

(url ? describe : describe.skip)(
  'native database model reads in PostgreSQL',
  () => {
    it('resolves only current accessible tables, fields and records', async () => {
      const db = new Kysely<any>({
        dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
        plugins: [new CamelCasePlugin()],
      });
      try {
        await sql`CREATE TEMP TABLE pages (id uuid PRIMARY KEY, title text, content jsonb, parent_page_id uuid,
        team_database_id uuid, space_id uuid, workspace_id uuid, slug_id text, deleted_at timestamptz)`.execute(
          db,
        );
        await sql`SET search_path TO pg_temp`.execute(db);
        await sql`CREATE TEMP TABLE spaces (id uuid PRIMARY KEY, slug text, deleted_at timestamptz)`.execute(
          db,
        );
        await sql`CREATE TEMP TABLE space_members (space_id uuid, group_id uuid, user_id uuid)`.execute(
          db,
        );
        await sql`CREATE TEMP TABLE page_access (id uuid, page_id uuid)`.execute(
          db,
        );
        await sql`CREATE TEMP TABLE page_permissions (page_access_id uuid, user_id uuid, group_id uuid)`.execute(
          db,
        );
        await sql`CREATE TEMP TABLE group_users (group_id uuid, user_id uuid)`.execute(
          db,
        );
        await sql`CREATE TEMP TABLE team_database_properties (database_id uuid, block_id uuid, id uuid, name text,
        kind text, settings jsonb, created_at timestamptz)`.execute(db);
        await sql`CREATE TEMP TABLE team_database_cells (database_id uuid, block_id uuid, record_id uuid, property_id uuid, value jsonb)`.execute(
          db,
        );

        const user = { id: randomUUID(), workspaceId: randomUUID() } as User;
        const acl = new PagePermissionRepo(
          db,
          null,
          null,
        ).canUserAccessPageExpression(user.id);
        const target = randomUUID(),
          block = randomUUID(),
          otherBlock = randomUUID(),
          space = randomUUID();
        const scalar = randomUUID(),
          choice = randomUUID();
        const host = { spaceId: space, workspaceId: user.workspaceId };
        const table = {
          type: 'subpages',
          attrs: { layout: 'table', databaseId: block, heading: 'Deals' },
        };
        const empty = {
          type: 'subpages',
          attrs: { layout: 'board', databaseId: otherBlock },
        };
        const content = json({
          type: 'doc',
          content: [{ type: 'blockquote', content: [table, empty] }],
        });
        await db
          .insertInto('pages')
          .values({
            id: target,
            title: 'Clients',
            slugId: 'clients-a',
            content,
            ...host,
          })
          .execute();
        await db
          .insertInto('pages')
          .values({
            id: randomUUID(),
            content,
            ...host,
            workspaceId: randomUUID(),
          })
          .execute();
        await db
          .insertInto('spaces')
          .values({ id: space, slug: 'sales' })
          .execute();
        await db
          .insertInto('spaceMembers')
          .values({ spaceId: space, userId: user.id })
          .execute();
        await db
          .insertInto('teamDatabaseProperties')
          .values([
            {
              databaseId: target,
              blockId: block,
              id: scalar,
              name: 'Budget',
              kind: 'number',
              settings: json({}),
            },
            {
              databaseId: target,
              blockId: block,
              id: choice,
              name: 'State',
              kind: 'select',
              settings: json({
                optionMeta: [{ key: 'won', label: 'Closed won' }],
              }),
            },
          ])
          .execute();
        const tables = await visibleModelTables(db, user, acl);
        expect(tables).toHaveLength(2);
        expect(tables).toContainEqual({
          pageId: target,
          blockId: block,
          label: 'Clients / Deals',
        });
        const copyId = randomUUID();
        await db
          .insertInto('pages')
          .values({
            id: copyId,
            title: 'Clients',
            slugId: 'clients-b',
            content,
            ...host,
          })
          .execute();
        expect(
          (await visibleModelTables(db, user, acl)).map((t) => t.label),
        ).toEqual(
          expect.arrayContaining([
            'Clients / Deals (sales / clients-a)',
            'Clients / Deals (sales / clients-b)',
          ]),
        );
        await db.deleteFrom('pages').where('id', '=', copyId).execute();
        expect(
          await visibleModelFields(db, user, target, otherBlock, acl),
        ).toEqual([{ id: otherBlock, name: 'Name', kind: 'text' }]);
        await expect(
          assertModelTable(db, user, target, randomUUID(), acl),
        ).rejects.toThrow();

        // A pre-inline database stored its columns under the page ID.
        const legacy = randomUUID();
        await db
          .insertInto('pages')
          .values({ ...host, id: legacy, title: 'Legacy', slugId: 'legacy' })
          .execute();
        await db
          .insertInto('teamDatabaseProperties')
          .values([
            {
              databaseId: legacy,
              blockId: legacy,
              id: randomUUID(),
              name: 'Old field',
              kind: 'text',
            },
            {
              databaseId: legacy,
              blockId: block,
              id: randomUUID(),
              name: 'Orphan',
              kind: 'text',
            },
          ])
          .execute();
        await assertModelTable(db, user, legacy, legacy, acl);
        await expect(
          assertModelTable(db, user, legacy, block, acl),
        ).rejects.toThrow();
        await db
          .updateTable('pages')
          .set({ content: json({ type: 'doc', content: [] }) })
          .where('id', '=', legacy)
          .execute();
        await expect(
          assertModelTable(db, user, legacy, legacy, acl),
        ).rejects.toThrow();

        const [alpha, beta, hidden, wrong, trashed, blank] = Array.from(
          { length: 6 },
          randomUUID,
        );
        const row = { ...host, parentPageId: target, teamDatabaseId: block };
        await db
          .insertInto('pages')
          .values([
            { ...row, id: alpha, title: 'Alpha', slugId: 'alpha' },
            { ...row, id: beta, title: 'Beta', slugId: 'beta' },
            { ...row, id: hidden, title: 'Private', slugId: 'secret' },
            {
              ...row,
              id: wrong,
              title: 'Wrong block',
              slugId: 'wrong',
              teamDatabaseId: otherBlock,
            },
            {
              ...row,
              id: trashed,
              title: 'Deleted',
              slugId: 'deleted',
              deletedAt: new Date(),
            },
            { ...row, id: blank, title: 'Blank budget', slugId: 'blank' },
          ])
          .execute();
        await db
          .insertInto('pageAccess')
          .values({ id: randomUUID(), pageId: hidden })
          .execute();
        const ref = { databaseId: target, blockId: block };
        await db
          .insertInto('teamDatabaseCells')
          .values([
            { ...ref, recordId: alpha, propertyId: scalar, value: json(4) },
            { ...ref, recordId: beta, propertyId: scalar, value: json(0) },
            { ...ref, recordId: hidden, propertyId: scalar, value: json(1000) },
            {
              ...ref,
              recordId: alpha,
              propertyId: choice,
              value: json('won'),
            },
          ])
          .execute();
        const ids = [beta, alpha, hidden, wrong, trashed, blank];
        const authorize = jest.fn();
        const controller = new TeamDatabaseController(
          db,
          {
            findById: async () => ({
              id: target,
              workspaceId: user.workspaceId,
            }),
          } as any,
          new PagePermissionRepo(db, null, null),
          { validateCanView: authorize } as any,
        );
        const inline = {
          pageId: target,
          targetPageId: target,
          targetBlockId: block,
          ids,
        };
        const rollupInline = () =>
          controller.inlineModelValue(
            {
              ...inline,
              kind: 'rollup',
              operation: 'sum',
              targetPropertyId: scalar,
            },
            user,
          );
        expect((await rollupInline()).value).toBe(4);
        const choiceLookup = await controller.inlineModelValue(
          { ...inline, kind: 'lookup', targetPropertyId: choice },
          user,
        );
        expect(choiceLookup.value).toEqual(['Closed won']);
        expect(Object.keys(choiceLookup.linkedRecords).sort()).toEqual(
          [alpha, beta, blank].sort(),
        );
        expect(authorize).toHaveBeenCalled();
        const records = await visibleModelTargets(
          db,
          user,
          target,
          block,
          ids,
          acl,
        );
        expect(records.map((r) => r.id).sort()).toEqual(
          [alpha, beta, blank].sort(),
        );
        expect(
          await searchModelRecords(db, user, target, block, 'ALPH', acl),
        ).toEqual([
          { id: alpha, title: 'Alpha', slugId: 'alpha', spaceSlug: 'sales' },
        ]);
        const common = { options: [], revision: 1 };
        const relation: RecordProperty<'relation'> = {
          ...common,
          id: randomUUID(),
          name: 'Clients',
          kind: 'relation',
          settings: { targetPageId: target, targetBlockId: block },
        };
        const lookup = (
          targetPropertyId: string,
        ): RecordProperty<'lookup'> => ({
          ...common,
          id: randomUUID(),
          name: 'Lookup',
          kind: 'lookup',
          settings: { relationPropertyId: relation.id, targetPropertyId },
        });
        const rollup = (
          operation: 'count' | 'sum' | 'average' | 'min' | 'max',
        ): RecordProperty<'rollup'> => ({
          ...common,
          id: randomUUID(),
          name: operation,
          kind: 'rollup',
          settings: {
            relationPropertyId: relation.id,
            operation,
            ...(operation !== 'count' && { targetPropertyId: scalar }),
          },
        });
        const names = lookup(block),
          state = lookup(choice);
        const columns = [
          relation,
          names,
          state,
          rollup('count'),
          rollup('sum'),
          rollup('average'),
          rollup('min'),
          rollup('max'),
        ];
        const source = randomUUID(),
          emptySource = randomUUID();
        const read = () =>
          resolveModelCells(db, user, acl, columns, [
            { recordId: source, propertyId: relation.id, value: ids },
            { recordId: emptySource, propertyId: null, value: null },
          ]);
        const result = await read();
        expect(
          result.cells.filter((c) => c.recordId === source).map((c) => c.value),
        ).toEqual([
          [beta, alpha, blank],
          ['Beta', 'Alpha', 'Blank budget'],
          ['Closed won'],
          3,
          4,
          2,
          0,
          4,
        ]);
        expect(
          result.cells
            .filter((c) => c.recordId === emptySource)
            .map((c) => c.value),
        ).toEqual([0]);
        expect(Object.keys(result.linkedRecords).sort()).toEqual(
          [alpha, beta, blank].sort(),
        );
        expect(JSON.stringify(result)).not.toContain(hidden);
        await db
          .updateTable('pages')
          .set({ title: 'Renamed' })
          .where('id', '=', alpha)
          .execute();
        expect((await read()).linkedRecords[alpha].title).toBe('Renamed');

        const restriction = randomUUID();
        await db
          .insertInto('pageAccess')
          .values({ id: restriction, pageId: target })
          .execute();
        expect(await rollupInline()).toEqual({
          value: null,
          linkedRecords: {},
        });
        const restricted = await read();
        expect(restricted.linkedRecords).toEqual({});
        expect(restricted.cells.map((c) => c.value)).toEqual([0, 0]);
        expect(JSON.stringify(restricted)).not.toContain(target);
        expect(JSON.stringify(restricted)).not.toContain(scalar);
        expect(await visibleModelTables(db, user, acl)).toEqual([]);
        await expect(
          visibleModelFields(db, user, target, block, acl),
        ).rejects.toThrow();
        await db
          .insertInto('pagePermissions')
          .values({ pageAccessId: restriction, userId: user.id })
          .execute();
        expect((await read()).linkedRecords[alpha].title).toBe('Renamed');
        const groupId = randomUUID();
        await db.updateTable('spaceMembers').set({ userId: null, groupId }).execute();
        await db.insertInto('groupUsers').values({ groupId, userId: user.id }).execute();
        expect((await read()).linkedRecords[alpha].title).toBe('Renamed');
        await db.deleteFrom('groupUsers').execute();
        expect(
          await visibleModelTargets(db, user, target, block, ids, acl),
        ).toEqual([]);
        expect(
          await searchModelRecords(db, user, target, block, '', acl),
        ).toEqual([]);
        expect(await visibleModelTables(db, user, acl)).toEqual([]);
        expect((await read()).linkedRecords).toEqual({});
      } finally {
        await db.destroy();
      }
    });
  },
);
