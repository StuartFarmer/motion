import { randomUUID } from 'node:crypto';
import { CamelCasePlugin, Kysely, sql } from 'kysely';
import { PostgresJSDialect } from 'kysely-postgres-js';
import postgres = require('postgres');
import { up as workspaces } from '../../../database/migrations/20240324T085500-workspaces';
import { up as users } from '../../../database/migrations/20240324T085600-users';
import { up as groups } from '../../../database/migrations/20240324T085700-groups';
import { up as spaces } from '../../../database/migrations/20240324T085900-spaces';
import { up as invitations } from '../../../database/migrations/20240324T086200-workspace_invitations';
import { up as expiry } from '../../../database/migrations/20261029T185047-workspace-invitation-expiry';
import { up as message } from '../../../database/migrations/20261109T152308-workspace-invitation-message';
import { up as projects } from '../../../database/migrations/20261201T090000-project-access';
import { up as scopeUniqueness } from '../../../database/migrations/20261201T235959-scoped-invitation-uniqueness';
import type { DbInterface } from '../../../database/types/db.interface';
import { UserRepo } from '../../../database/repos/user/user.repo';
import { WorkspaceInvitationService } from './workspace-invitation.service';

const url = process.env.PROJECT_TEST_DATABASE_URL;

(url ? describe : describe.skip)(
  'PostgreSQL scoped invitation lifecycle',
  () => {
    it('keeps pending grants separate and applies each exactly once to the invited account', async () => {
      const db = new Kysely<DbInterface>({
        dialect: new PostgresJSDialect({ postgres: postgres(url, { max: 1 }) }),
        plugins: [new CamelCasePlugin()],
      });
      const schema = 'scoped_invite_' + randomUUID().replace(/-/g, '');
      const userRepo = new UserRepo(db);
      const service = new WorkspaceInvitationService(
        userRepo,
        {} as any,
        { sendToQueue: jest.fn() } as any,
        { getUrl: () => 'https://acme.example' } as any,
        { createSessionAndToken: () => 'session' } as any,
        db,
        {} as any,
        { isCloud: () => false } as any,
        { log: jest.fn() } as any,
        {
          assertSeatsAvailable: jest.fn(),
          assertSeatForNewMember: jest.fn(),
        } as any,
        { emitToUsers: jest.fn() } as any,
      );

      try {
        await db.schema.createSchema(schema).execute();
        await sql`SET search_path TO ${sql.id(schema)}, public`.execute(db);
        await sql`CREATE FUNCTION gen_uuid_v7() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid() $$`.execute(
          db,
        );
        for (const up of [
          workspaces,
          users,
          groups,
          spaces,
          invitations,
          expiry,
          message,
        ])
          await up(db);
        await sql`ALTER TABLE users ADD COLUMN has_generated_password boolean`.execute(
          db,
        );
        await sql`ALTER TABLE spaces ADD COLUMN is_personal boolean DEFAULT false, ADD COLUMN archived_at timestamptz`.execute(
          db,
        );
        const workspace = await db
          .insertInto('workspaces')
          .values({ name: 'Acme' })
          .returningAll()
          .executeTakeFirstOrThrow();
        const owner = await db
          .insertInto('users')
          .values({
            workspaceId: workspace.id,
            role: 'owner',
            email: 'owner@example.com',
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await projects(db);
        await scopeUniqueness(db);
        const space = await db
          .insertInto('spaces')
          .values({
            workspaceId: workspace.id,
            projectId: workspace.id,
            name: 'Restricted',
            slug: 'restricted',
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await db
          .insertInto('spaceMembers')
          .values({ spaceId: space.id, userId: owner.id, role: 'admin' })
          .execute();

        const email = 'ada@example.com';
        await service.createScopedInvitation(
          { email, spaceId: space.id },
          workspace,
          owner,
        );
        await service.createScopedInvitation(
          { email, projectId: workspace.id, accessRole: 'writer' },
          workspace,
          owner,
        );
        await service.createScopedInvitation(
          { email, spaceId: space.id },
          workspace,
          owner,
        );
        await service.createScopedInvitation(
          { email, spaceId: space.id, accessRole: 'writer' },
          workspace,
          owner,
        );
        const pending = await db
          .selectFrom('workspaceInvitations')
          .selectAll()
          .execute();
        expect(pending).toHaveLength(3);
        const [local, project] = [
          pending.find((r) => r.spaceId && r.accessRole === 'reader'),
          pending.find((r) => r.projectId),
        ];
        const signup = {
          invitationId: local.id,
          token: local.token,
          name: 'Ada',
          password: 'correct-horse',
        };
        await expect(
          service.getInvitationById(signup, workspace),
        ).resolves.toMatchObject({
          spaceId: space.id,
          spaceName: 'Restricted',
          projectId: null,
          accountExists: false,
        });
        await expect(
          service.getInvitationById(
            { ...signup, token: 'wrong-token' },
            workspace,
          ),
        ).rejects.toThrow();
        await expect(
          service.acceptInvitation(
            { ...signup, token: 'wrong-token' },
            workspace,
          ),
        ).rejects.toThrow();
        await expect(
          service.acceptInvitation(signup, { ...workspace, id: randomUUID() }),
        ).rejects.toThrow();
        await expect(
          service.acceptInvitation(signup, workspace),
        ).resolves.toEqual({ authToken: 'session' });
        await expect(
          service.acceptInvitation(signup, workspace),
        ).rejects.toThrow();

        const account = await userRepo.findByEmail(email, workspace.id);
        expect(account).toMatchObject({ isSpaceGuest: true, role: 'member' });
        const projectRole = () =>
          db
            .selectFrom('projectMembers')
            .select('role')
            .where('userId', '=', account.id)
            .execute();
        expect(await projectRole()).toEqual([]);
        expect(
          await db
            .selectFrom('spaceMembers')
            .select('role')
            .where('userId', '=', account.id)
            .execute(),
        ).toEqual([{ role: 'reader' }]);
        expect(
          await db.selectFrom('groupUsers').selectAll().execute(),
        ).toHaveLength(0);

        const token = { invitationId: project.id, token: project.token };
        await expect(
          service.getInvitationById(token, workspace),
        ).resolves.toMatchObject({ accountExists: true });
        await expect(
          service.acceptExistingInvitation(token, workspace, owner),
        ).rejects.toThrow();
        await service.acceptExistingInvitation(token, workspace, account);
        expect(await projectRole()).toEqual([{ role: 'writer' }]);
        const superseded = pending.find(
          (r) => r.spaceId && r.accessRole === 'writer',
        );
        await service.createScopedInvitation(
          { email, spaceId: space.id, accessRole: 'writer' },
          workspace,
          owner,
        );
        await expect(
          service.acceptExistingInvitation(
            { invitationId: superseded.id, token: superseded.token },
            workspace,
            account,
          ),
        ).rejects.toThrow();
        const direct = await service.createScopedInvitation(
          { email, projectId: workspace.id },
          workspace,
          owner,
        );
        expect(direct).toEqual({ granted: true });
        expect(await projectRole()).toEqual([{ role: 'writer' }]);
        expect(
          await db.selectFrom('workspaceInvitations').selectAll().execute(),
        ).toHaveLength(0);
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
