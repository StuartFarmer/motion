import { Test, TestingModule } from '@nestjs/testing';
import { SpaceService } from './space.service';
import { SpaceRepo } from '@docmost/db/repos/space/space.repo';

describe('SpaceService', () => {
  let service: SpaceService;
  const spaceRepo = { slugExists: jest.fn(), insertSpace: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [SpaceService, { provide: SpaceRepo, useValue: spaceRepo }],
    })
      .useMocker(() => ({}))
      .compile();

    service = module.get<SpaceService>(SpaceService);
  });

  it('opens new project spaces to project members while keeping personal spaces separate', async () => {
    const general = { name: 'General', slug: 'general', projectId: 'project' };
    await service.create('owner', 'workspace', general);
    expect(spaceRepo.insertSpace).toHaveBeenLastCalledWith(
      expect.objectContaining({
        projectId: 'project',
        inheritProjectAccess: true,
      }),
      undefined,
    );
    await service.create('owner', 'workspace', general, undefined, {
      isPersonal: true,
    });
    expect(spaceRepo.insertSpace).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: null, inheritProjectAccess: false }),
      undefined,
    );
  });
});

describe('SpaceService updateSpace', () => {
  it('ignores a null disableExport', async () => {
    const spaceRepo = {
      findById: jest.fn().mockResolvedValue({
        id: 'space-1',
        settings: { export: { disabled: true } },
      }),
      updateExportSettings: jest.fn(),
      updateSpace: jest.fn().mockResolvedValue({ id: 'space-1' }),
    };
    const auditService = { log: jest.fn() };
    const db = { transaction: () => ({ execute: (fn: any) => fn({}) }) };
    const service = new SpaceService(
      spaceRepo as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      db as any,
      {} as any,
      auditService as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.updateSpace(
      { spaceId: 'space-1', disableExport: null } as any,
      'ws-1',
    );

    expect(spaceRepo.updateExportSettings).not.toHaveBeenCalled();
    expect(auditService.log).not.toHaveBeenCalled();
  });
});
