import { WorkspaceService } from './workspace.service';
import { UserRole } from '../../../common/helpers/types/permission';

const workspaceId = 'workspace-1';
const userId = 'user-1';
const authUser = { id: 'admin-1', role: UserRole.ADMIN } as any;

function buildService() {
  const trx = {
    deleteFrom: jest.fn(() => ({
      where: jest.fn(() => ({ execute: jest.fn() })),
    })),
  };
  const db = {
    transaction: () => ({ execute: (cb: (t: any) => any) => cb(trx) }),
  };
  const workspaceRepo = {
    findById: jest.fn().mockResolvedValue({ id: workspaceId }),
    updateWorkspace: jest.fn(),
  };
  const userRepo = {
    findById: jest.fn().mockResolvedValue({
      id: userId,
      role: UserRole.MEMBER,
      deactivatedAt: null,
      deletedAt: null,
    }),
    updateUser: jest.fn(),
    roleCountByWorkspaceId: jest.fn().mockResolvedValue(2),
  };
  const repoDeletingByUser = () => ({
    deleteByUserAndWorkspace: jest.fn(),
  });
  const userSessionRepo = { revokeByUserId: jest.fn() };
  const integrationConnectionRepo = { deleteUserConnections: jest.fn() };

  const service = new WorkspaceService(
    workspaceRepo as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    userRepo as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    repoDeletingByUser() as any,
    repoDeletingByUser() as any,
    db as any,
    { add: jest.fn() } as any,
    {} as any,
    {} as any,
    { log: jest.fn() } as any,
    userSessionRepo as any,
    integrationConnectionRepo as any,
    { disconnectUser: jest.fn() } as any,
    { recheckAccess: jest.fn() } as any,
    { refreshSeatUsage: jest.fn(), assertSeatsAvailable: jest.fn() } as any,
  );

  return { service, trx, integrationConnectionRepo, workspaceRepo, userRepo };
}

describe('WorkspaceService user offboarding', () => {
  it('only hands off project creation when the designated owner steps down', async () => {
    const { service, trx, workspaceRepo, userRepo } = buildService();
    const owner = { id: userId, role: UserRole.OWNER } as any;
    const nextOwner = { id: 'next-owner', role: UserRole.OWNER } as any;
    workspaceRepo.findById.mockResolvedValue({
      id: workspaceId,
      projectOwnerId: userId,
    });
    userRepo.findById.mockResolvedValue(owner);
    const change = { userId, role: UserRole.MEMBER };

    await expect(
      service.updateWorkspaceUserRole(nextOwner, change, workspaceId),
    ).rejects.toThrow('deployment owner');
    expect(userRepo.updateUser).not.toHaveBeenCalled();

    const owners = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      executeTakeFirstOrThrow: jest.fn().mockResolvedValue(nextOwner),
    };
    Object.assign(trx, { selectFrom: () => owners });
    await service.updateWorkspaceUserRole(owner, change, workspaceId);
    expect(workspaceRepo.updateWorkspace).toHaveBeenCalledWith(
      { projectOwnerId: nextOwner.id },
      workspaceId,
      trx,
    );
    expect(userRepo.updateUser).toHaveBeenCalledWith(
      { role: UserRole.MEMBER },
      userId,
      workspaceId,
      trx,
    );
  });

  it('deletes personal integration connections on deactivation', async () => {
    const { service, trx, integrationConnectionRepo } = buildService();

    await service.deactivateUser(authUser, userId, workspaceId);

    expect(
      integrationConnectionRepo.deleteUserConnections,
    ).toHaveBeenCalledWith(userId, trx);
  });

  it('deletes personal integration connections on deletion', async () => {
    const { service, trx, integrationConnectionRepo } = buildService();

    await service.deleteUser(authUser, userId, workspaceId);

    expect(trx.deleteFrom).toHaveBeenCalledWith('projectMembers');
    expect(trx.deleteFrom).toHaveBeenCalledWith('spaceAccessOverrides');
    expect(
      integrationConnectionRepo.deleteUserConnections,
    ).toHaveBeenCalledWith(userId, trx);
  });
});
