import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AcceptInviteDto,
  InvitationTokenDto,
  InviteUserDto,
  ScopedInviteDto,
} from '../dto/invitation.dto';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { sql } from 'kysely';
import { executeTx } from '@docmost/db/utils';
import {
  Group,
  User,
  Workspace,
  WorkspaceInvitation,
} from '@docmost/db/types/entity.types';
import { MailService } from '../../../integrations/mail/mail.service';
import InvitationEmail from '@docmost/transactional/emails/invitation-email';
import { GroupUserRepo } from '@docmost/db/repos/group/group-user.repo';
import InvitationAcceptedEmail from '@docmost/transactional/emails/invitation-accepted-email';
import { WsService } from '../../../ws/ws.service';
import { SessionService } from '../../session/session.service';
import { nanoIdGen, stripLinks } from '../../../common/helpers';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { executeWithCursorPagination } from '@docmost/db/pagination/cursor-pagination';
import { DomainService } from 'src/integrations/environment/domain.service';
import { InjectQueue } from '@nestjs/bullmq';
import { QueueJob, QueueName } from '../../../integrations/queue/constants';
import { Queue } from 'bullmq';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import {
  validateAllowedEmail,
  validateSsoEnforcement,
} from '../../auth/auth.util';
import { AuditEvent, AuditResource } from '../../../common/events/audit-events';
import {
  AUDIT_SERVICE,
  IAuditService,
} from '../../../integrations/audit/audit.service';
import {
  getWorkspaceDefaultLocale,
  getWorkspaceDefaultPageEditMode,
  isAdminActingOnOwner,
  normalizeInvitationMessage,
} from '../workspace.util';
import { INVITATION_EXPIRY_DAYS } from '../workspace.constants';
import { addDays } from 'date-fns';
import { WorkspaceSeatService } from './workspace-seat.service';
import {
  requireProjectManager,
  requireSpaceManager,
} from '../../project/project.access';
import { isUserDisabled } from '../../../common/helpers/utils';
import { SpaceRole, UserRole } from '../../../common/helpers/types/permission';

type InviteScope = Pick<
  WorkspaceInvitation,
  'spaceId' | 'projectId' | 'accessRole'
>;

@Injectable()
export class WorkspaceInvitationService {
  private readonly logger = new Logger(WorkspaceInvitationService.name);
  constructor(
    private userRepo: UserRepo,
    private groupUserRepo: GroupUserRepo,
    private mailService: MailService,
    private domainService: DomainService,
    private sessionService: SessionService,
    @InjectKysely() private readonly db: KyselyDB,
    @InjectQueue(QueueName.BILLING_QUEUE) private billingQueue: Queue,
    private readonly environmentService: EnvironmentService,
    @Inject(AUDIT_SERVICE) private readonly auditService: IAuditService,
    private readonly workspaceSeatService: WorkspaceSeatService,
    private readonly ws: WsService,
  ) {}

  async getInvitations(
    workspaceId: string,
    pagination: PaginationOptions,
    userId: string,
  ) {
    let query = this.db
      .selectFrom('workspaceInvitations')
      .select([
        'id',
        'email',
        'role',
        'workspaceId',
        'projectId',
        'spaceId',
        'accessRole',
        'createdAt',
        'expiresAt',
      ])
      .where((eb) =>
        eb.or([eb('accessRole', 'is', null), eb('invitedById', '=', userId)]),
      )
      .where('workspaceId', '=', workspaceId);

    if (pagination.query) {
      query = query.where((eb) =>
        eb(
          sql`email`,
          'ilike',
          sql`f_unaccent(${'%' + pagination.query + '%'})`,
        ),
      );
    }

    return executeWithCursorPagination(query, {
      perPage: pagination.limit,
      cursor: pagination.cursor,
      beforeCursor: pagination.beforeCursor,
      fields: [{ expression: 'id', direction: 'asc' }],
      parseCursor: (cursor) => ({ id: cursor.id }),
    });
  }

  async getInvitationById(dto: InvitationTokenDto, workspace: Workspace) {
    const invitation = await this.db
      .selectFrom('workspaceInvitations')
      .select([
        'id',
        'email',
        'createdAt',
        'expiresAt',
        'projectId',
        'spaceId',
        'accessRole',
      ])
      .select((eb) => [
        eb
          .selectFrom('spaces')
          .select('slug')
          .whereRef('spaces.id', '=', 'workspaceInvitations.spaceId')
          .as('spaceSlug'),
        eb
          .selectFrom('spaces')
          .select('name')
          .whereRef('spaces.id', '=', 'workspaceInvitations.spaceId')
          .as('spaceName'),
        eb
          .selectFrom('projects')
          .select('name')
          .whereRef('projects.id', '=', 'workspaceInvitations.projectId')
          .as('projectName'),
      ])
      .where('id', '=', dto.invitationId)
      .where('token', '=', dto.token)
      .where('workspaceId', '=', workspace.id)
      .executeTakeFirst();

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.expiresAt < new Date()) {
      throw new BadRequestException('Invitation has expired');
    }

    const accountExists = invitation.accessRole
      ? !!(await this.userRepo.findByEmail(invitation.email, workspace.id))
      : false;
    return { ...invitation, accountExists, enforceSso: workspace.enforceSso };
  }

  async getInvitationTokenById(invitationId: string, workspaceId: string) {
    const invitation = await this.db
      .selectFrom('workspaceInvitations')
      .select([
        'id',
        'email',
        'role',
        'token',
        'expiresAt',
        'spaceId',
        'projectId',
        'accessRole',
      ])
      .where('id', '=', invitationId)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst();

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    return invitation;
  }

  async createInvitation(
    inviteUserDto: InviteUserDto,
    workspace: Workspace,
    authUser: User,
  ): Promise<void> {
    const { role, groupIds } = inviteUserDto;
    const emails = [
      ...new Set(inviteUserDto.emails.map((email) => email.toLowerCase())),
    ];
    const message = normalizeInvitationMessage(inviteUserDto.message);

    if (isAdminActingOnOwner(authUser.role, role)) {
      throw new ForbiddenException();
    }

    await this.workspaceSeatService.assertSeatsAvailable(workspace.id);

    let invites: WorkspaceInvitation[] = [];

    try {
      await executeTx(this.db, async (trx) => {
        // we do not want to invite existing members
        const findExistingUsers = await trx
          .selectFrom('users')
          .select(['email'])
          .where('users.email', 'in', emails)
          .where('users.workspaceId', '=', workspace.id)
          .execute();

        let existingUserEmails = [];
        if (findExistingUsers) {
          existingUserEmails = findExistingUsers.map((user) => user.email);
        }

        // filter out existing users; a repeated email would fail the upsert
        const inviteEmails = emails.filter(
          (email) => !existingUserEmails.includes(email),
        );

        let validGroups = [];
        if (groupIds && groupIds.length > 0) {
          validGroups = await trx
            .selectFrom('groups')
            .select(['id', 'name'])
            .where('groups.id', 'in', groupIds)
            .where('groups.workspaceId', '=', workspace.id)
            .execute();
        }

        const invitesToInsert = inviteEmails.map((email) => ({
          email: email,
          role: role,
          token: nanoIdGen(16),
          workspaceId: workspace.id,
          invitedById: authUser.id,
          groupIds: validGroups?.map((group: Partial<Group>) => group.id),
          expiresAt: addDays(new Date(), INVITATION_EXPIRY_DAYS),
          message,
        }));

        if (invitesToInsert.length < 1) {
          return;
        }

        // re-inviting an expired invitation renews it; live ones are left alone
        invites = await trx
          .insertInto('workspaceInvitations')
          .values(invitesToInsert)
          .onConflict((oc) =>
            oc
              .constraint('invitations_email_scope_unique')
              .doUpdateSet((eb) => ({
                role: eb.ref('excluded.role'),
                token: eb.ref('excluded.token'),
                groupIds: eb.ref('excluded.groupIds'),
                invitedById: eb.ref('excluded.invitedById'),
                expiresAt: eb.ref('excluded.expiresAt'),
                message: eb.ref('excluded.message'),
                updatedAt: new Date(),
              }))
              .where('workspaceInvitations.expiresAt', '<', new Date()),
          )
          .returningAll()
          .execute();
      });
    } catch (err) {
      this.logger.error(`createInvitation - ${err}`);
      throw new BadRequestException(
        'An error occurred while processing the invitations.',
      );
    }

    // do not send code to do nothing users
    if (invites) {
      invites.forEach((invitation: WorkspaceInvitation) => {
        this.sendInvitationMail(
          invitation.id,
          invitation.email,
          invitation.token,
          authUser.name,
          workspace.hostname,
          invitation.message,
        );
      });

      // Audit log for each invitation created
      for (const invitation of invites) {
        this.auditService.log({
          event: AuditEvent.WORKSPACE_INVITE_CREATED,
          resourceType: AuditResource.WORKSPACE_INVITATION,
          resourceId: invitation.id,
          changes: {
            after: {
              email: invitation.email,
              role: invitation.role,
              ...(invitation.message ? { message: invitation.message } : {}),
            },
          },
          metadata: {
            groupIds: invitation.groupIds,
          },
        });
      }
    }
  }

  private async assertCanInvite(
    scope: Pick<InviteScope, 'projectId' | 'spaceId'>,
    workspaceId: string,
    user: User,
    trx?: KyselyTransaction,
  ) {
    if (!user || user.workspaceId !== workspaceId || isUserDisabled(user)) {
      throw new ForbiddenException();
    }
    await executeTx(
      this.db,
      async (tx) => {
        if (scope.projectId)
          await requireProjectManager(tx, user, scope.projectId);
        if (scope.spaceId) {
          const space = await requireSpaceManager(tx, user, scope.spaceId);
          if (
            space.archivedAt ||
            (scope.projectId && scope.projectId !== space.projectId)
          ) {
            throw new BadRequestException(
              'The space is unavailable for this invitation',
            );
          }
        }
      },
      trx,
    );
  }

  private async grantScope(
    trx: KyselyTransaction,
    scope: InviteScope,
    recipient: Pick<User, 'id' | 'email' | 'workspaceId'>,
    invitedById: string,
  ) {
    const userId = recipient.id;
    if (
      scope.accessRole !== SpaceRole.READER &&
      scope.accessRole !== SpaceRole.WRITER
    ) {
      throw new BadRequestException('Invalid invited role');
    }

    if (scope.spaceId) {
      const override = await trx
        .selectFrom('spaceAccessOverrides')
        .select('role')
        .where('spaceId', '=', scope.spaceId)
        .where('userId', '=', userId)
        .executeTakeFirst();
      if (
        override?.role === 'none' ||
        (override?.role === 'reader' && scope.accessRole === 'writer')
      ) {
        throw new BadRequestException(
          'A space access override prevents this grant. Update the member’s space access.',
        );
      }
    }

    // Only a writer invite can raise an existing reader grant. Admins keep their role.
    if (scope.projectId) {
      await trx
        .insertInto('projectMembers')
        .values({ projectId: scope.projectId, userId, role: scope.accessRole })
        .onConflict((oc) =>
          oc
            .columns(['projectId', 'userId'])
            .doUpdateSet({ role: scope.accessRole })
            .where('projectMembers.role', '=', SpaceRole.READER),
        )
        .execute();
    }
    if (scope.spaceId) {
      await trx
        .insertInto('spaceMembers')
        .values({
          spaceId: scope.spaceId,
          userId,
          role: scope.accessRole,
          addedById: invitedById,
        })
        .onConflict((oc) =>
          oc
            .columns(['spaceId', 'userId'])
            .doUpdateSet({ role: scope.accessRole })
            .where('spaceMembers.role', '=', SpaceRole.READER),
        )
        .execute();
    }
    // A fulfilled link must not regrant access after a later removal.
    await trx
      .deleteFrom('workspaceInvitations')
      .where('workspaceId', '=', recipient.workspaceId)
      .where('email', '=', recipient.email.toLowerCase())
      .where('spaceId', scope.spaceId ? '=' : 'is', scope.spaceId)
      .where('projectId', scope.projectId ? '=' : 'is', scope.projectId)
      .where(
        'accessRole',
        'in',
        scope.accessRole === 'writer' ? ['reader', 'writer'] : ['reader'],
      )
      .execute();
  }

  async createScopedInvitation(
    dto: ScopedInviteDto,
    workspace: Workspace,
    user: User,
  ) {
    if (!dto.projectId && !dto.spaceId)
      throw new BadRequestException('Choose a project or space');
    const email = dto.email.toLowerCase();
    const scope: InviteScope = {
      projectId: dto.projectId ?? null,
      spaceId: dto.spaceId ?? null,
      accessRole: dto.accessRole ?? SpaceRole.READER,
    };
    validateAllowedEmail(email, workspace);

    let existingUserId: string;
    const invitation = await executeTx(this.db, async (trx) => {
      await this.assertCanInvite(scope, workspace.id, user, trx);
      const existing = await this.userRepo.findByEmail(email, workspace.id, {
        trx,
      });
      if (existing) {
        if (isUserDisabled(existing))
          throw new BadRequestException('This account is inactive');
        existingUserId = existing.id;
        await this.grantScope(trx, scope, existing, user.id);
        return;
      }

      await this.workspaceSeatService.assertSeatsAvailable(workspace.id);
      return trx
        .insertInto('workspaceInvitations')
        .values({
          ...scope,
          email,
          workspaceId: workspace.id,
          invitedById: user.id,
          role: UserRole.MEMBER,
          token: nanoIdGen(16),
          expiresAt: addDays(new Date(), INVITATION_EXPIRY_DAYS),
        })
        .onConflict((oc) =>
          oc.constraint('invitations_email_scope_unique').doUpdateSet((eb) => ({
            token: eb
              .case()
              .when('workspaceInvitations.expiresAt', '<', new Date())
              .then(eb.ref('excluded.token'))
              .else(eb.ref('workspaceInvitations.token'))
              .end(),
            invitedById: user.id,
            expiresAt: eb.ref('excluded.expiresAt'),
            updatedAt: new Date(),
          })),
        )
        .returningAll()
        .executeTakeFirstOrThrow();
    });

    this.auditService.log({
      event: AuditEvent.WORKSPACE_INVITE_CREATED,
      resourceType: AuditResource.WORKSPACE_INVITATION,
      resourceId: invitation?.id,
      changes: { after: { email, ...scope } },
      metadata: { existingAccount: !invitation },
    });
    if (!invitation) {
      await this.notifyRecipient(existingUserId);
      return { granted: true };
    }

    const inviteLink =
      !this.environmentService.isCloud() && user.role === UserRole.OWNER
        ? await this.buildInviteLink({
            invitationId: invitation.id,
            inviteToken: invitation.token,
            hostname: workspace.hostname,
          })
        : undefined;
    try {
      await this.sendInvitationMail(
        invitation.id,
        email,
        invitation.token,
        user.name,
        workspace.hostname,
      );
    } catch (error) {
      if (!inviteLink) throw error;
      this.logger.warn('Could not queue scoped invitation email');
      return { granted: false, inviteLink, emailFailed: true };
    }
    return { granted: false, inviteLink };
  }

  private async claimInvitation(
    dto: InvitationTokenDto,
    workspace: Workspace,
    trx: KyselyTransaction,
    account: 'new' | 'existing',
  ) {
    const invitation = await trx
      .selectFrom('workspaceInvitations')
      .selectAll()
      .where('id', '=', dto.invitationId)
      .where('workspaceId', '=', workspace.id)
      .where('token', '=', dto.token)
      .executeTakeFirst();

    if (!invitation) throw new BadRequestException('Invalid invitation');
    if (invitation.expiresAt < new Date())
      throw new BadRequestException('Invitation has expired');
    validateAllowedEmail(invitation.email, workspace);
    if (invitation.accessRole) {
      const inviter = await this.userRepo.findById(
        invitation.invitedById,
        workspace.id,
        { trx },
      );
      await this.assertCanInvite(invitation, workspace.id, inviter, trx);
    }
    if (account === 'new') {
      await this.workspaceSeatService.assertSeatForNewMember(workspace.id);
    }
    const claimed = await trx
      .deleteFrom('workspaceInvitations')
      .where('id', '=', invitation.id)
      .where('workspaceId', '=', workspace.id)
      .where('token', '=', dto.token)
      .where('expiresAt', '>=', new Date())
      .returning('id')
      .executeTakeFirst();
    if (!claimed)
      throw new BadRequestException('Invitation expired or already accepted');
    return invitation;
  }

  private async notifyRecipient(userId: string) {
    try {
      await this.ws.emitToUsers([userId], { operation: 'spaceAccessChanged' });
    } catch (error) {
      this.logger.warn(`Could not refresh recipient space access: ${error}`);
    }
  }

  async acceptExistingInvitation(
    dto: InvitationTokenDto,
    workspace: Workspace,
    user: User,
  ) {
    await executeTx(this.db, async (trx) => {
      const invitation = await this.claimInvitation(
        dto,
        workspace,
        trx,
        'existing',
      );
      if (
        !invitation.accessRole ||
        user.workspaceId !== workspace.id ||
        user.email.toLowerCase() !== invitation.email.toLowerCase()
      ) {
        throw new ForbiddenException('Sign in with the invited email address');
      }
      await this.grantScope(trx, invitation, user, invitation.invitedById);
    });
    await this.notifyRecipient(user.id);
  }

  async acceptInvitation(
    dto: AcceptInviteDto,
    workspace: Workspace,
  ): Promise<{
    authToken?: string;
    requiresLogin?: boolean;
    message?: string;
  }> {
    let newUser: User;
    let invitation: WorkspaceInvitation;

    try {
      await executeTx(this.db, async (trx) => {
        invitation = await this.claimInvitation(dto, workspace, trx, 'new');
        if (!invitation.accessRole) validateSsoEnforcement(workspace);
        if (!workspace.enforceSso && !dto.password)
          throw new BadRequestException('Password is required');
        if (
          await this.userRepo.findByEmail(invitation.email, workspace.id, {
            trx,
          })
        ) {
          throw new BadRequestException(
            'Sign in with your existing account to accept this invitation',
          );
        }
        newUser = await this.userRepo.insertUser(
          {
            name: dto.name,
            email: invitation.email,
            emailVerifiedAt: new Date(),
            password: workspace.enforceSso ? nanoIdGen(48) : dto.password,
            role: invitation.accessRole ? UserRole.MEMBER : invitation.role,
            isSpaceGuest: !!invitation.accessRole,
            invitedById: invitation.invitedById,
            workspaceId: workspace.id,
          },
          trx,
          {
            pageEditMode: getWorkspaceDefaultPageEditMode(workspace),
            locale: getWorkspaceDefaultLocale(workspace),
          },
        );

        if (invitation.accessRole) {
          await this.grantScope(
            trx,
            invitation,
            newUser,
            invitation.invitedById,
          );
          return;
        }

        // add user to default group
        await this.groupUserRepo.addUserToDefaultGroup(
          newUser.id,
          workspace.id,
          trx,
        );

        if (invitation.groupIds && invitation.groupIds.length > 0) {
          // Ensure the groups are valid
          const validGroups = await trx
            .selectFrom('groups')
            .select(['id', 'name'])
            .where('groups.id', 'in', invitation.groupIds)
            .where('groups.workspaceId', '=', workspace.id)
            .execute();

          if (validGroups && validGroups.length > 0) {
            const groupUsersToInsert = validGroups.map((group) => ({
              userId: newUser.id,
              groupId: group.id,
            }));

            // add user to groups specified during invite
            await trx
              .insertInto('groupUsers')
              .values(groupUsersToInsert)
              .onConflict((oc) => oc.columns(['userId', 'groupId']).doNothing())
              .execute();
          }
        }
      });
    } catch (err: any) {
      if (err instanceof HttpException) throw err;
      this.logger.error(`acceptInvitation - ${err}`);
      if (err.message.includes('unique constraint')) {
        throw new BadRequestException('Invitation already accepted');
      }
      throw new BadRequestException(
        'Failed to accept invitation. An error occurred.',
      );
    }

    if (!newUser) {
      return;
    }

    // notify the inviter
    const invitedByUser = await this.userRepo.findById(
      invitation.invitedById,
      workspace.id,
    );

    if (invitedByUser) {
      const emailTemplate = InvitationAcceptedEmail({
        invitedUserName: newUser.name,
        invitedUserEmail: newUser.email,
      });

      await this.mailService.sendToQueue({
        to: invitedByUser.email,
        subject: `${newUser.name} has accepted your Docmost invite`,
        template: emailTemplate,
      });
    }

    this.auditService.log({
      event: AuditEvent.USER_CREATED,
      resourceType: AuditResource.USER,
      resourceId: newUser.id,
      changes: {
        after: {
          name: newUser.name,
          email: newUser.email,
          role: invitation.role,
        },
      },
      metadata: {
        source: 'invitation',
        invitationId: invitation.id,
      },
    });

    if (this.environmentService.isCloud()) {
      await this.billingQueue.add(QueueJob.STRIPE_SEATS_SYNC, {
        workspaceId: workspace.id,
      });
    }

    if (workspace.enforceMfa || workspace.enforceSso) {
      return {
        requiresLogin: true,
      };
    }

    const authToken = await this.sessionService.createSessionAndToken(newUser);
    return { authToken };
  }

  async resendInvitation(
    invitationId: string,
    workspace: Workspace,
    user: User,
  ): Promise<void> {
    const invitation = await this.db
      .selectFrom('workspaceInvitations')
      .selectAll()
      .where('id', '=', invitationId)
      .where('workspaceId', '=', workspace.id)
      .executeTakeFirst();

    if (!invitation) {
      throw new BadRequestException('Invitation not found');
    }

    if (invitation.accessRole)
      await this.assertCanInvite(invitation, workspace.id, user);
    const token = await this.renewInvitation(invitation, workspace.id);

    const invitedByUser = await this.userRepo.findById(
      invitation.invitedById,
      workspace.id,
    );

    await this.sendInvitationMail(
      invitation.id,
      invitation.email,
      token,
      invitedByUser.name,
      workspace.hostname,
      invitation.message,
    );

    this.auditService.log({
      event: AuditEvent.WORKSPACE_INVITE_RESENT,
      resourceType: AuditResource.WORKSPACE_INVITATION,
      resourceId: invitation.id,
      metadata: {
        email: invitation.email,
        role: invitation.role,
      },
    });
  }

  private async renewInvitation(
    invitation: Pick<WorkspaceInvitation, 'id' | 'token' | 'expiresAt'>,
    workspaceId: string,
  ): Promise<string> {
    const expired = invitation.expiresAt < new Date();
    if (expired) {
      await this.workspaceSeatService.assertSeatsAvailable(workspaceId);
    }

    // expired links stay dead; a live invite keeps its token for earlier emails
    const token = expired ? nanoIdGen(16) : invitation.token;

    await this.db
      .updateTable('workspaceInvitations')
      .set({
        token,
        expiresAt: addDays(new Date(), INVITATION_EXPIRY_DAYS),
        updatedAt: new Date(),
      })
      .where('id', '=', invitation.id)
      .execute();

    return token;
  }

  async revokeInvitation(
    invitationId: string,
    workspaceId: string,
    user: User,
  ): Promise<void> {
    const invitation = await this.db
      .selectFrom('workspaceInvitations')
      .select([
        'id',
        'email',
        'role',
        'message',
        'accessRole',
        'projectId',
        'spaceId',
      ])
      .where('id', '=', invitationId)
      .where('workspaceId', '=', workspaceId)
      .executeTakeFirst();

    if (invitation?.accessRole)
      await this.assertCanInvite(invitation, workspaceId, user);

    await this.db
      .deleteFrom('workspaceInvitations')
      .where('id', '=', invitationId)
      .where('workspaceId', '=', workspaceId)
      .execute();

    if (invitation) {
      this.auditService.log({
        event: AuditEvent.WORKSPACE_INVITE_REVOKED,
        resourceType: AuditResource.WORKSPACE_INVITATION,
        resourceId: invitation.id,
        changes: {
          before: {
            email: invitation.email,
            role: invitation.role,
            ...(invitation.message ? { message: invitation.message } : {}),
          },
        },
      });
    }
  }

  async getInvitationLinkById(
    invitationId: string,
    workspace: Workspace,
    user: User,
  ): Promise<string> {
    const invitation = await this.getInvitationTokenById(
      invitationId,
      workspace.id,
    );
    if (invitation.accessRole) {
      if (user.role !== UserRole.OWNER) throw new ForbiddenException();
      await this.assertCanInvite(invitation, workspace.id, user);
    }
    let inviteToken = invitation.token;

    // instances without SMTP rely on this link, so it renews an expired invite
    if (invitation.expiresAt < new Date()) {
      inviteToken = await this.renewInvitation(invitation, workspace.id);

      this.auditService.log({
        event: AuditEvent.WORKSPACE_INVITE_RESENT,
        resourceType: AuditResource.WORKSPACE_INVITATION,
        resourceId: invitation.id,
        metadata: {
          email: invitation.email,
          role: invitation.role,
          source: 'copy_link',
        },
      });
    }

    return this.buildInviteLink({
      invitationId,
      inviteToken,
      hostname: workspace.hostname,
    });
  }

  async buildInviteLink(opts: {
    invitationId: string;
    inviteToken: string;
    hostname?: string;
  }): Promise<string> {
    const { invitationId, inviteToken, hostname } = opts;
    return `${this.domainService.getUrl(hostname)}/invites/${invitationId}?token=${inviteToken}`;
  }

  async sendInvitationMail(
    invitationId: string,
    inviteeEmail: string,
    inviteToken: string,
    invitedByName: string,
    hostname?: string,
    message?: string | null,
  ): Promise<void> {
    const inviteLink = await this.buildInviteLink({
      invitationId,
      inviteToken,
      hostname,
    });

    const inviterName = invitedByName || 'A workspace member';
    const emailTemplate = InvitationEmail({
      inviteLink,
      expiresInDays: INVITATION_EXPIRY_DAYS,
      invitedByName: stripLinks(inviterName).replace(/\s+/g, ' ').trim(),
      message,
    });

    await this.mailService.sendToQueue({
      to: inviteeEmail,
      subject: `${inviterName} invited you to Docmost`,
      template: emailTemplate,
    });
  }
}
