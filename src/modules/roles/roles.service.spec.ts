import { PrismaService } from '../../database/prisma.service';
import { RolesService } from './roles.service';

describe('RolesService', () => {
  const prisma = {
    role: {
      findMany: jest.fn(),
    },
  };

  const service = new RolesService(prisma as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  it('returns roles ordered by name ascending', async () => {
    const roles = [
      { id: 'r1', name: 'MALL_ADMIN', description: null },
      { id: 'r2', name: 'SUPER_ADMIN', description: null },
    ];
    prisma.role.findMany.mockResolvedValue(roles);

    await expect(service.findAll()).resolves.toEqual(roles);
    expect(prisma.role.findMany).toHaveBeenCalledWith({ orderBy: { name: 'asc' } });
  });

  it('propagates prisma failures', async () => {
    prisma.role.findMany.mockRejectedValue(new Error('db down'));

    await expect(service.findAll()).rejects.toThrow('db down');
  });
});