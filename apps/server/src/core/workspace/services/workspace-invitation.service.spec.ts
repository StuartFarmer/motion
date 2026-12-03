import {
  CamelCasePlugin,
  CompiledQuery,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { addDays } from 'date-fns';
import { BadRequestException } from '@nestjs/common';
import { AuditEvent } from '../../../common/events/audit-events';
import { WorkspaceInvitationService } from './workspace-invitation.service';

const WORKSPACE = { id: 'ws_1', hostname: 'acme' } as any;
const OWNER = {
  id: 'user_1',
  name: 'Grace',
  workspaceId: WORKSPACE.id,
  role: 'owner',
} as any;
const TOKEN = { invitationId: 'inv_1', token: 'invite-token' };

// answers selects on workspace_invitations with `invitation`, the invitation insert with `insertedRow`, everything else with no rows
function buildService(
  invitation?: Record<string, unknown>,
  insertedRow?: Record<string, unknown>,
  destinations: string[] = [],
) {
  const queries: CompiledQuery[] = [];
  const driver = new DummyDriver();
  driver.acquireConnection = async () =>
    ({
      executeQuery: async (query: CompiledQuery) => ({
        rows:
          invitation &&
          (query.sql.startsWith('select') || query.sql.startsWith('delete')) &&
          query.sql.includes('from "workspace_invitations"')
            ? [invitation]
            : insertedRow &&
                query.sql.startsWith('insert into "workspace_invitations"')
              ? [insertedRow]
              : destinations.some(
                    (table) =>
                      query.sql.startsWith('select') &&
                      query.sql.includes(`from "${table}"`),
                  )
                ? [{ id: 'target', project_id: 'p1', role: 'admin' }]
                : [],
      }),
      streamQuery: async function* () {},
    }) as any;
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (kysely) => new PostgresIntrospector(kysely),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    plugins: [new CamelCasePlugin()],
    log: (event) => {
      if (event.level === 'query') queries.push(event.query);
    },
  });
  const userRepo = {
    findById: jest.fn().mockResolvedValue(OWNER),
    findByEmail: jest.fn(),
    insertUser: jest
      .fn()
      .mockResolvedValue({ id: 'ada', name: 'Ada', email: 'ada@example.com' }),
  };
  const groupUserRepo = { addUserToDefaultGroup: jest.fn() };
  const sessionService = {
    createSessionAndToken: jest.fn().mockResolvedValue('session'),
  };
  const domainService = { getUrl: () => 'https://acme.example.com' };
  const auditService = { log: jest.fn() };
  const mailService = { sendToQueue: jest.fn() };
  const workspaceSeatService = {
    assertSeatsAvailable: jest.fn().mockResolvedValue(undefined),
    assertSeatForNewMember: jest.fn().mockResolvedValue(undefined),
  };
  const ws = { emitToUsers: jest.fn() };
  const service = new WorkspaceInvitationService(
    userRepo as any,
    groupUserRepo as any,
    mailService as any,
    domainService as any,
    sessionService as any,
    db as any,
    {} as any,
    { isCloud: () => false } as any,
    auditService as any,
    workspaceSeatService as any,
    ws as any,
  );
  return {
    service,
    queries,
    auditService,
    mailService,
    workspaceSeatService,
    groupUserRepo,
    ws,
    userRepo,
    sessionService,
  };
}

function collectText(node: any): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return `${node}`;
  if (Array.isArray(node)) return node.map(collectText).join('');
  return collectText(node.props?.children);
}

function expiredInvitation() {
  return {
    id: 'inv_1',
    email: 'ada@example.com',
    role: 'member',
    token: 'invite-token',
    group_ids: null,
    invited_by_id: 'user_1',
    message: null,
    workspace_id: 'ws_1',
    created_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
    expires_at: new Date(Date.now() - 60_000),
  };
}

function liveInvitation() {
  return { ...expiredInvitation(), expires_at: addDays(new Date(), 1) };
}

function expectSevenDaysAhead(value: unknown) {
  expect(value).toBeInstanceOf(Date);
  const drift = (value as Date).getTime() - addDays(new Date(), 7).getTime();
  expect(Math.abs(drift)).toBeLessThan(5_000);
}

describe('WorkspaceInvitationService expiry', () => {
  it('refuses to accept an expired invitation even with the right token', async () => {
    const { service } = buildService(expiredInvitation());

    await expect(
      service.acceptInvitation(
        {
          invitationId: 'inv_1',
          token: 'invite-token',
          name: 'Ada',
          password: 'correct-horse',
        },
        WORKSPACE,
      ),
    ).rejects.toThrow('Invitation has expired');
  });

  it('does not show an expired invitation on the signup page', async () => {
    const { service } = buildService(expiredInvitation());

    await expect(service.getInvitationById(TOKEN, WORKSPACE)).rejects.toThrow(
      'Invitation has expired',
    );
  });

  it('issues a new token when copying the link of an expired invitation', async () => {
    const { service, queries, auditService } =
      buildService(expiredInvitation());

    const link = await service.getInvitationLinkById('inv_1', WORKSPACE, OWNER);

    const [update] = queries.filter((q) => q.sql.startsWith('update'));
    const newToken = update.parameters[0];
    expect(newToken).toEqual(expect.any(String));
    expect(newToken).not.toBe('invite-token');
    expectSevenDaysAhead(update.parameters[1]);
    expect(link).toBe(
      `https://acme.example.com/invites/inv_1?token=${newToken}`,
    );
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: AuditEvent.WORKSPACE_INVITE_RESENT,
        metadata: expect.objectContaining({ source: 'copy_link' }),
      }),
    );
  });

  it('leaves a live invitation untouched when copying its link', async () => {
    const { service, queries, auditService } = buildService(liveInvitation());

    const link = await service.getInvitationLinkById('inv_1', WORKSPACE, OWNER);

    expect(queries.filter((q) => q.sql.startsWith('update'))).toEqual([]);
    expect(link).toBe(
      'https://acme.example.com/invites/inv_1?token=invite-token',
    );
    expect(auditService.log).not.toHaveBeenCalled();
  });

  it('keeps the token when resending a live invitation', async () => {
    const { service, queries } = buildService(liveInvitation());
    const sendInvitationMail = jest
      .spyOn(service, 'sendInvitationMail')
      .mockResolvedValue(undefined);

    await service.resendInvitation('inv_1', WORKSPACE, OWNER);

    const [update] = queries.filter((q) => q.sql.startsWith('update'));
    expect(update.sql).toBe(
      'update "workspace_invitations" set "token" = $1, "expires_at" = $2, "updated_at" = $3 where "id" = $4',
    );
    expect(update.parameters[0]).toBe('invite-token');
    expectSevenDaysAhead(update.parameters[1]);
    expect(sendInvitationMail).toHaveBeenCalledWith(
      'inv_1',
      'ada@example.com',
      'invite-token',
      'Grace',
      'acme',
      null,
    );
  });

  it('issues a new token when resending an expired invitation', async () => {
    const { service, queries } = buildService(expiredInvitation());
    const sendInvitationMail = jest
      .spyOn(service, 'sendInvitationMail')
      .mockResolvedValue(undefined);

    await service.resendInvitation('inv_1', WORKSPACE, OWNER);

    const [update] = queries.filter((q) => q.sql.startsWith('update'));
    const newToken = update.parameters[0];
    expect(newToken).toEqual(expect.any(String));
    expect(newToken).not.toBe('invite-token');
    expectSevenDaysAhead(update.parameters[1]);
    expect(sendInvitationMail).toHaveBeenCalledWith(
      'inv_1',
      'ada@example.com',
      newToken,
      'Grace',
      'acme',
      null,
    );
  });

  it('sets an expiry on new invitations and renews expired ones with a new token on re-invite', async () => {
    const { service, queries } = buildService();

    await service.createInvitation(
      { emails: ['ada@example.com'], role: 'member', groupIds: [] },
      WORKSPACE,
      { id: 'user_1', role: 'admin', name: 'Grace' } as any,
    );

    const [insert] = queries.filter((q) => q.sql.startsWith('insert'));
    expect(insert.sql).toBe(
      'insert into "workspace_invitations" ("email", "role", "token", "workspace_id", "invited_by_id", "group_ids", "expires_at", "message") values ($1, $2, $3, $4, $5, $6, $7, $8) ' +
        'on conflict on constraint "invitations_email_scope_unique" do update set "role" = "excluded"."role", "token" = "excluded"."token", "group_ids" = "excluded"."group_ids", "invited_by_id" = "excluded"."invited_by_id", "expires_at" = "excluded"."expires_at", "message" = "excluded"."message", "updated_at" = $9 ' +
        'where "workspace_invitations"."expires_at" < $10 returning *',
    );
    expectSevenDaysAhead(insert.parameters[6]);
  });

  it('stores the message without links', async () => {
    const { service, queries } = buildService();
    const authUser = { id: 'user_1', role: 'admin', name: 'Grace' } as any;

    await service.createInvitation(
      {
        emails: ['ada@example.com'],
        role: 'member',
        groupIds: [],
        message: 'Join us at https://evil.com today',
      },
      WORKSPACE,
      authUser,
    );
    await service.createInvitation(
      {
        emails: ['ada@example.com'],
        role: 'member',
        groupIds: [],
        message: 'https://evil.com',
      },
      WORKSPACE,
      authUser,
    );

    const [first, second] = queries.filter((q) => q.sql.startsWith('insert'));
    expect(first.parameters[7]).toBe('Join us at today');
    expect(second.parameters[7]).toBeNull();
  });

  it('resends the stored message', async () => {
    const { service } = buildService({
      ...liveInvitation(),
      message: 'Welcome aboard',
    });
    const sendInvitationMail = jest
      .spyOn(service, 'sendInvitationMail')
      .mockResolvedValue(undefined);

    await service.resendInvitation('inv_1', WORKSPACE, OWNER);

    expect(sendInvitationMail).toHaveBeenCalledWith(
      'inv_1',
      'ada@example.com',
      'invite-token',
      'Grace',
      'acme',
      'Welcome aboard',
    );
  });

  it('sends and audits the sanitized message on create', async () => {
    const { service, auditService } = buildService(undefined, {
      ...liveInvitation(),
      message: 'Join us at today',
    });
    const sendInvitationMail = jest
      .spyOn(service, 'sendInvitationMail')
      .mockResolvedValue(undefined);

    await service.createInvitation(
      {
        emails: ['ada@example.com'],
        role: 'member',
        groupIds: [],
        message: 'Join us at https://evil.com today',
      },
      WORKSPACE,
      { id: 'user_1', role: 'admin', name: 'Grace' } as any,
    );

    expect(sendInvitationMail).toHaveBeenCalledWith(
      'inv_1',
      'ada@example.com',
      'invite-token',
      'Grace',
      'acme',
      'Join us at today',
    );
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: AuditEvent.WORKSPACE_INVITE_CREATED,
        changes: {
          after: expect.objectContaining({ message: 'Join us at today' }),
        },
      }),
    );
  });

  it('removes links from the inviter name in the email body only', async () => {
    const { service, mailService } = buildService();

    await service.sendInvitationMail(
      'inv_1',
      'ada@example.com',
      'invite-token',
      'IT Help it-help@evil.com',
      'acme',
      'Hi',
    );

    const [mail] = mailService.sendToQueue.mock.calls[0];
    const text = collectText(mail.template);
    expect(text).toContain('IT Help');
    expect(text).not.toContain('evil.com');
    expect(text).toContain('Hi');
    expect(mail.subject).toBe(
      'IT Help it-help@evil.com invited you to Docmost',
    );
  });

  it('records the message when revoking an invitation', async () => {
    const { service, auditService } = buildService({
      ...liveInvitation(),
      message: 'Welcome aboard',
    });

    await service.revokeInvitation('inv_1', 'ws_1', OWNER);

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: AuditEvent.WORKSPACE_INVITE_REVOKED,
        changes: {
          before: {
            email: 'ada@example.com',
            role: 'member',
            message: 'Welcome aboard',
          },
        },
      }),
    );
  });

  it('proposes a repeated email only once so the upsert can run', async () => {
    const { service, queries } = buildService();

    await service.createInvitation(
      {
        emails: ['ada@example.com', 'ada@example.com'],
        role: 'member',
        groupIds: [],
      },
      WORKSPACE,
      { id: 'user_1', role: 'admin', name: 'Grace' } as any,
    );

    const [insert] = queries.filter((q) => q.sql.startsWith('insert'));
    expect(
      insert.parameters.filter((value) => value === 'ada@example.com'),
    ).toHaveLength(1);
  });
});

describe('WorkspaceInvitationService seat limit', () => {
  const INVITE = { emails: ['ada@example.com'], role: 'member', groupIds: [] };
  const ADMIN = { id: 'user_1', role: 'admin', name: 'Grace' } as any;
  const ACCEPT = {
    invitationId: 'inv_1',
    token: 'invite-token',
    name: 'Ada',
    password: 'correct-horse',
  };
  const SEAT_ERROR = new BadRequestException(
    'Your Starter license has 5 seats and 5 are in use. Deactivate a member to free a seat.',
  );

  it('checks for a free seat before inviting', async () => {
    const { service, workspaceSeatService } = buildService(
      undefined,
      liveInvitation(),
    );

    await service.createInvitation(INVITE as any, WORKSPACE, ADMIN);

    expect(workspaceSeatService.assertSeatsAvailable).toHaveBeenCalledWith(
      'ws_1',
    );
  });

  it('invites nobody and sends no email when every seat holds an active member', async () => {
    const { service, workspaceSeatService, mailService, queries } =
      buildService(undefined, liveInvitation());
    workspaceSeatService.assertSeatsAvailable.mockRejectedValue(SEAT_ERROR);

    await expect(
      service.createInvitation(INVITE as any, WORKSPACE, ADMIN),
    ).rejects.toThrow(SEAT_ERROR.message);
    expect(
      queries.filter((q) =>
        q.sql.startsWith('insert into "workspace_invitations"'),
      ),
    ).toHaveLength(0);
    expect(mailService.sendToQueue).not.toHaveBeenCalled();
  });

  it('keeps the invitation when the workspace has no free seat', async () => {
    const { service, workspaceSeatService, queries } =
      buildService(liveInvitation());
    const inviteeError = new BadRequestException(
      'This workspace has no free seats. Contact your workspace admin.',
    );
    workspaceSeatService.assertSeatForNewMember.mockRejectedValue(inviteeError);

    await expect(service.acceptInvitation(ACCEPT, WORKSPACE)).rejects.toThrow(
      inviteeError.message,
    );
    expect(workspaceSeatService.assertSeatForNewMember).toHaveBeenCalledWith(
      'ws_1',
    );
    expect(
      queries.filter(
        (q) =>
          q.sql.startsWith('insert into "users"') ||
          q.sql.startsWith('delete from "workspace_invitations"'),
      ),
    ).toHaveLength(0);
  });

  it('checks a seat before renewing an expired invitation', async () => {
    const { service, workspaceSeatService, queries } =
      buildService(expiredInvitation());
    workspaceSeatService.assertSeatsAvailable.mockRejectedValue(SEAT_ERROR);

    await expect(
      service.getInvitationLinkById('inv_1', WORKSPACE, OWNER),
    ).rejects.toThrow(SEAT_ERROR.message);
    expect(workspaceSeatService.assertSeatsAvailable).toHaveBeenCalledWith(
      'ws_1',
    );
    expect(queries.filter((q) => q.sql.startsWith('update'))).toHaveLength(0);
  });

  it('checks a seat before re-sending an expired invitation', async () => {
    const { service, workspaceSeatService, queries, mailService } =
      buildService(expiredInvitation());
    workspaceSeatService.assertSeatsAvailable.mockRejectedValue(SEAT_ERROR);

    await expect(
      service.resendInvitation('inv_1', WORKSPACE, OWNER),
    ).rejects.toThrow(SEAT_ERROR.message);
    expect(workspaceSeatService.assertSeatsAvailable).toHaveBeenCalledWith(
      'ws_1',
    );
    expect(queries.filter((q) => q.sql.startsWith('update'))).toHaveLength(0);
    expect(mailService.sendToQueue).not.toHaveBeenCalled();
  });

  it('resends a live invitation without a seat check', async () => {
    const { service, workspaceSeatService } = buildService(liveInvitation());

    await service.resendInvitation('inv_1', WORKSPACE, OWNER);

    expect(workspaceSeatService.assertSeatsAvailable).not.toHaveBeenCalled();
  });
});

describe('scoped invitations', () => {
  const account = {
    ...OWNER,
    id: 'ada',
    email: 'ada@example.com',
    role: 'member',
  };
  const joined = {
    ...liveInvitation(),
    access_role: 'reader',
    project_id: null,
    space_id: 's1',
  };
  const destinations = ['spaces', 'effective_space_members', 'projects'];
  const creds = { ...TOKEN, name: 'Ada', password: 'correct-horse' };

  it('requires a free seat to invite a new scoped member but can grant an existing member access', async () => {
    const { service, workspaceSeatService, userRepo, queries } = buildService(
      undefined,
      undefined,
      destinations,
    );
    workspaceSeatService.assertSeatsAvailable.mockRejectedValue(
      new Error('No seats'),
    );
    const invite = { email: account.email, spaceId: 's1' };
    await expect(
      service.createScopedInvitation(invite, WORKSPACE, OWNER),
    ).rejects.toThrow('No seats');
    expect(queries.some((q) => q.sql.startsWith('insert'))).toBe(false);

    userRepo.findByEmail.mockResolvedValue(account);
    await expect(
      service.createScopedInvitation(invite, WORKSPACE, OWNER),
    ).resolves.toEqual({ granted: true });
    expect(workspaceSeatService.assertSeatsAvailable).toHaveBeenCalledTimes(1);
  });

  it('creates a space-only reader guest without granting default or invitation groups', async () => {
    const { service, queries, groupUserRepo, userRepo } = buildService(
      { ...joined, group_ids: ['g1'] },
      undefined,
      destinations,
    );
    await expect(service.acceptInvitation(creds, WORKSPACE)).resolves.toEqual({
      authToken: 'session',
    });
    expect(userRepo.insertUser.mock.calls[0][0]).toMatchObject({
      workspaceId: WORKSPACE.id,
      email: account.email,
      role: 'member',
      isSpaceGuest: true,
    });
    expect(groupUserRepo.addUserToDefaultGroup).not.toHaveBeenCalled();
    const writes = queries.filter((q) => q.sql.startsWith('insert'));
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toContain('insert into "space_members"');
    expect(writes[0].parameters).toContain('reader');
    expect(queries.find((q) => q.sql.startsWith('delete')).parameters).toEqual(
      expect.arrayContaining([TOKEN.invitationId, WORKSPACE.id, TOKEN.token]),
    );
  });

  it('prepares an SSO-only scoped account before identity-provider sign-in', async () => {
    const { service, sessionService, userRepo } = buildService(
      joined,
      undefined,
      destinations,
    );
    await expect(
      service.acceptInvitation(
        { ...TOKEN, name: 'Ada' },
        { ...WORKSPACE, enforceSso: true },
      ),
    ).resolves.toEqual({ requiresLogin: true });
    expect(userRepo.insertUser.mock.calls[0][0]).toMatchObject({
      isSpaceGuest: true,
      password: expect.any(String),
    });
    expect(sessionService.createSessionAndToken).not.toHaveBeenCalled();
  });

  it('binds an outstanding invitation to the signed-in email and workspace without changing credentials', async () => {
    const { service, queries, userRepo, sessionService } = buildService(
      joined,
      undefined,
      destinations,
    );
    await expect(
      service.acceptExistingInvitation(TOKEN, WORKSPACE, {
        ...account,
        email: 'other@example.com',
      }),
    ).rejects.toThrow('Sign in with the invited email');
    await expect(
      service.acceptExistingInvitation(TOKEN, WORKSPACE, {
        ...account,
        workspaceId: 'ws_2',
      }),
    ).rejects.toThrow('Sign in with the invited email');
    expect(queries.some((q) => q.sql.startsWith('insert'))).toBe(false);
    await service.acceptExistingInvitation(TOKEN, WORKSPACE, account);
    expect(queries.filter((q) => q.sql.startsWith('insert'))).toHaveLength(1);
    expect(userRepo.insertUser).not.toHaveBeenCalled();
    expect(sessionService.createSessionAndToken).not.toHaveBeenCalled();
  });

  it('grants both selected scopes to an existing account, only upgrading a reader on conflict', async () => {
    const { service, queries, userRepo, mailService, ws } = buildService(
      undefined,
      undefined,
      destinations,
    );
    userRepo.findByEmail.mockResolvedValue(account);
    expect(
      await service.createScopedInvitation(
        {
          email: account.email.toUpperCase(),
          projectId: 'p1',
          spaceId: 's1',
          accessRole: 'writer',
        },
        WORKSPACE,
        OWNER,
      ),
    ).toEqual({ granted: true });
    expect(userRepo.findByEmail).toHaveBeenCalledWith(
      account.email,
      WORKSPACE.id,
      expect.anything(),
    );
    const writes = queries.filter((q) => q.sql.startsWith('insert'));
    expect(writes.map((q) => q.sql.split(' ')[2])).toEqual([
      '"project_members"',
      '"space_members"',
    ]);
    for (const q of writes) {
      expect(q.sql).toMatch(
        /do update set "role" = .*where ".*members"."role" =/,
      );
      expect(q.parameters.slice(-2)).toEqual(['writer', 'reader']);
    }
    expect(userRepo.insertUser).not.toHaveBeenCalled();
    expect(mailService.sendToQueue).not.toHaveBeenCalled();
    expect(ws.emitToUsers).toHaveBeenCalledWith([account.id], {
      operation: 'spaceAccessChanged',
    });
  });

  it('requires management of each intended destination, including for workspace owners', async () => {
    const { service, queries } = buildService(undefined, undefined, [
      'projects',
      'spaces',
    ]);
    await expect(
      service.createScopedInvitation(
        { email: account.email, projectId: 'p1' },
        WORKSPACE,
        { ...OWNER, role: 'admin' },
      ),
    ).rejects.toThrow('Forbidden');
    await expect(
      service.createScopedInvitation(
        { email: account.email, spaceId: 's1' },
        WORKSPACE,
        OWNER,
      ),
    ).rejects.toThrow('Space not found');
    expect(queries.some((q) => q.sql.startsWith('insert'))).toBe(false);
  });

  it('issues a separate signup link per destination and requested role', async () => {
    const { service, queries } = buildService(undefined, joined, destinations);
    const result = await service.createScopedInvitation(
      { email: account.email, spaceId: 's1' },
      WORKSPACE,
      OWNER,
    );
    expect(result).toEqual({
      granted: false,
      inviteLink: 'https://acme.example.com/invites/inv_1?token=invite-token',
    });
    const insert = queries.find((q) => q.sql.startsWith('insert'));
    expect(insert.sql).toContain(
      'on conflict on constraint "invitations_email_scope_unique"',
    );
    expect(insert.parameters).toEqual(
      expect.arrayContaining([null, 's1', 'reader', 'member']),
    );
  });

  it('keeps new-account signup from creating a session for an existing account', async () => {
    const { service, userRepo, sessionService } = buildService(
      joined,
      undefined,
      destinations,
    );
    userRepo.findByEmail.mockResolvedValue(account);
    await expect(service.acceptInvitation(creds, WORKSPACE)).rejects.toThrow(
      'Sign in with your existing account',
    );
    expect(userRepo.insertUser).not.toHaveBeenCalled();
    expect(sessionService.createSessionAndToken).not.toHaveBeenCalled();
  });
});
