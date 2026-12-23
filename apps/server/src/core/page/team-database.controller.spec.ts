import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import { up as addProperties } from '../../database/migrations/20261130T090000-team-database-properties';
import { up as scopeBlocks } from '../../database/migrations/20261130T111000-scope-inline-databases';
import { up as addSettings } from '../../database/migrations/20261130T143000-team-property-settings';
import type { User } from '@docmost/db/types/entity.types';
import { PageService } from './services/page.service';
import { TeamDatabaseController } from './team-database.controller';

const url = process.env.TEAM_DATABASE_TEST_DATABASE_URL;

(url ? describe : describe.skip)(
  'team database properties in PostgreSQL',
  () => {
    it('snapshots defaults and commits new options with their cell update', async () => {
      const db = new Kysely<any>({
        dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
        plugins: [new CamelCasePlugin()],
      });
      try {
        // Keep migrations and controller transactions in this connection's temporary schema.
        await sql`CREATE TEMP TABLE pages (id uuid PRIMARY KEY, parent_page_id uuid,
        space_id uuid, workspace_id uuid, deleted_at timestamptz, updated_at timestamptz,
        last_updated_by_id uuid, content jsonb)`.execute(db);
        await sql`SET search_path TO pg_temp`.execute(db);
        await addProperties(db);
        await scopeBlocks(db);
        await addSettings(db);

        const user = { id: randomUUID(), workspaceId: randomUUID() } as User;
        const spaceId = randomUUID();
        const parent = {
          id: randomUUID(),
          spaceId,
          workspaceId: user.workspaceId,
        };
        await db.insertInto('pages').values(parent).execute();
        const pages = {
          findById: (id: string, { trx = db } = {}) =>
            trx
              .selectFrom('pages')
              .selectAll()
              .where('id', '=', id)
              .executeTakeFirst(),
          insertPage: (
            record: typeof parent & { parentPageId: string },
            trx: Kysely<any>,
          ) =>
            trx
              .insertInto('pages')
              .values({
                ...parent,
                id: randomUUID(),
                parentPageId: record.parentPageId,
              })
              .returningAll()
              .executeTakeFirstOrThrow(),
        };
        const controller = new TeamDatabaseController(
          db,
          pages as any,
          { canUserAccessPageExpression: () => sql`true` } as any,
          { validateCanEdit: jest.fn(), validateCanView: jest.fn() } as any,
        );
        const settings = {
          defaultStatus: 'next_step',
          optionMeta: [{ key: 'next_step', label: 'Next step' }],
        };
        const pageId = parent.id;
        await controller.save(
          {
            pageId,
            name: 'State',
            kind: 'status',
            options: ['next_step'],
            settings,
          },
          user,
        );
        const [state] = (await controller.read({ pageId }, user)).properties;
        expect(state.settings).toEqual(settings);

        const service: PageService = Object.assign(
          Object.create(PageService.prototype),
          {
            db,
            pageRepo: pages,
            nextPagePosition: () => 'a0',
            watcherService: { addPageWatchers: jest.fn() },
          },
        );
        const record = await service.create(user.id, user.workspaceId, {
          spaceId,
          parentPageId: pageId,
        });
        const read = () => controller.read({ pageId }, user);
        expect((await read()).cells[0].value).toBe('next_step');
        const edit = {
          pageId,
          id: state.id,
          recordId: record.id,
          revision: state.revision,
          value: 'in_review',
          addChoices: true,
        };
        await expect(
          controller.setCell({ ...edit, previous: null }, user),
        ).rejects.toThrow(/cell was edited/i);
        expect((await read()).properties[0]).toEqual(state);
        await controller.setCell({ ...edit, previous: 'next_step' }, user);
        const updated = await read();
        expect(updated.properties[0].options).toEqual([
          'next_step',
          'in_review',
        ]);
        expect(updated.properties[0].revision).toBe(state.revision + 1);
        expect(updated.cells[0].value).toBe('in_review');
        await expect(
          controller.setCell(
            { ...edit, value: 'stale', previous: 'in_review' },
            user,
          ),
        ).rejects.toThrow(/column changed/i);
        const change = {
          pageId,
          id: state.id,
          name: 'State',
          options: updated.properties[0].options,
        };
        await controller.save(
          { ...change, revision: state.revision + 1, kind: 'multi-select' },
          user,
        );
        expect((await read()).cells[0].value).toEqual(['in_review']);
        await controller.setCell(
          {
            ...edit,
            revision: state.revision + 2,
            previous: ['in_review'],
            value: ['in_review', 'next_step'],
          },
          user,
        );
        await expect(
          controller.save(
            { ...change, revision: state.revision + 2, kind: 'select' },
            user,
          ),
        ).rejects.toThrow(/Existing cells/);
        expect((await read()).cells[0].value).toEqual([
          'in_review',
          'next_step',
        ]);
        const identity = { pageId, id: state.id, revision: state.revision + 2 };
        const choices = await controller.typeOptions(identity, user);
        expect(choices.kinds.includes('select')).toBe(false);
        await controller.setCell(
          {
            ...identity,
            recordId: record.id,
            previous: ['in_review', 'next_step'],
            value: [],
          },
          user,
        );
        expect(
          (await controller.typeOptions(identity, user)).kinds.includes(
            'select',
          ),
        ).toBe(true);
        await controller.save({ ...change, ...identity, kind: 'select' }, user);
        expect((await read()).cells).toEqual([]);

        await controller.save(
          { pageId, name: 'Budget', kind: 'text', options: [] },
          user,
        );
        const budget = (await read()).properties.find(
          (p) => p.name === 'Budget',
        )!;
        const budgetId = { pageId, id: budget.id, revision: budget.revision };
        const numberIsAvailable = async () =>
          (await controller.typeOptions(budgetId, user)).kinds.includes(
            'number',
          );
        const saveNumber = () =>
          controller.save(
            { ...budgetId, name: budget.name, options: [], kind: 'number' },
            user,
          );
        const setBudget = (
          recordId: string,
          previous: string | null,
          value: string,
        ) =>
          controller.setCell({ ...budgetId, recordId, previous, value }, user);
        expect(await numberIsAvailable()).toBe(true);
        await setBudget(record.id, null, ' +012.50 ');
        expect(await numberIsAvailable()).toBe(true);
        const other = await pages.insertPage(
          { ...parent, parentPageId: pageId },
          db,
        );
        await setBudget(other.id, null, 'pending');
        await db
          .updateTable('pages')
          .set({ deletedAt: new Date() })
          .where('id', '=', other.id)
          .execute();
        expect((await read()).cells.map((c) => c.value)).toEqual([' +012.50 ']);
        expect(await numberIsAvailable()).toBe(false);
        await expect(saveNumber()).rejects.toThrow(/Existing cells/);
        expect((await read()).cells[0].value).toBe(' +012.50 ');
        await db
          .updateTable('pages')
          .set({ deletedAt: null })
          .where('id', '=', other.id)
          .execute();
        await setBudget(other.id, 'pending', '0');
        expect(await numberIsAvailable()).toBe(true);
        await saveNumber();
        const budgetValues = async () =>
          (await read()).cells.map((cell) => cell.value).sort();
        expect(await budgetValues()).toEqual([0, 12.5]);
        await expect(controller.typeOptions(budgetId, user)).rejects.toThrow(
          /Column changed/,
        );
        await controller.save(
          {
            ...budgetId,
            revision: budgetId.revision + 1,
            name: budget.name,
            options: [],
            kind: 'text',
          },
          user,
        );
        expect(await budgetValues()).toEqual(['0', '12.5']);
      } finally {
        await db.destroy();
      }
    });
  },
);
