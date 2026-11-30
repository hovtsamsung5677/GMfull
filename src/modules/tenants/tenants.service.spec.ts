import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { TenantsService } from './tenants.service';

describe('TenantsService', () => {
  const prisma = {
    tenant: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    fileAsset: {
      findFirst: jest.fn(),
    },
    promotion: {
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const service = new TenantsService(prisma as unknown as PrismaService);

  const tenant = {
    id: 't1',
    name: 'Tenant One',
    legalName: 'Tenant One LLC',
    description: null,
    phone: null,
    email: null,
    website: null,
    logoAssetId: null,
    isActive: true,
  };

  const tx = {
    tenant: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    promotion: {
      updateMany: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(
      async (callback: (client: unknown) => Promise<unknown>) => callback(tx),
    );
  });

  it('filters by search across tenant fields', async () => {
    prisma.tenant.findMany.mockResolvedValue([]);

    await service.findAdmin({ search: 'tenant', isActive: true, page: 2, limit: 5 } as never);

    const arg = prisma.tenant.findMany.mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
      skip: number;
      take: number;
    };
    expect(arg.where).toEqual({
      isActive: true,
      OR: [
        { name: { contains: 'tenant', mode: 'insensitive' } },
        { legalName: { contains: 'tenant', mode: 'insensitive' } },
        { description: { contains: 'tenant', mode: 'insensitive' } },
        { phone: { contains: 'tenant', mode: 'insensitive' } },
        { email: { contains: 'tenant', mode: 'insensitive' } },
        { website: { contains: 'tenant', mode: 'insensitive' } },
      ],
    });
    expect(arg.skip).toBe(5);
    expect(arg.take).toBe(5);
  });

  it('filters by store category and floor', async () => {
    prisma.tenant.findMany.mockResolvedValue([]);

    await service.findAdmin({ categoryId: 'c1', floorId: 'f1' } as never);

    const arg = prisma.tenant.findMany.mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
    };
    expect(arg.where).toEqual({
      stores: { some: { categoryId: 'c1', floorId: 'f1' } },
    });
  });

  it('throws when the tenant is missing', async () => {
    prisma.tenant.findUnique.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toThrow(NotFoundException);
  });

  it('validates the logo asset on create', async () => {
    prisma.fileAsset.findFirst.mockResolvedValue(null);

    await expect(service.create({ name: 'Tenant', logoAssetId: 'a1' } as never)).rejects.toThrow(
      'Tenant logo asset not found or inactive',
    );
    expect(prisma.tenant.create).not.toHaveBeenCalled();
  });

  it('creates a tenant with isActive=true by default', async () => {
    prisma.tenant.create.mockResolvedValue(tenant);

    await service.create({ name: 'Tenant One' } as never);

    const arg = prisma.tenant.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.isActive).toBe(true);
  });

  it('deactivates promotions when an active tenant is deactivated', async () => {
    tx.tenant.findUnique.mockResolvedValue({ id: 't1', isActive: true });
    tx.tenant.update.mockResolvedValue({ ...tenant, isActive: false });

    await service.update('t1', { name: 'Renamed', isActive: false } as never, 'u1');

    expect(tx.promotion.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', isActive: true, deletedAt: null },
      data: { isActive: false, updatedById: 'u1' },
    });
  });

  it('does not touch promotions when the tenant was already inactive', async () => {
    tx.tenant.findUnique.mockResolvedValue({ id: 't1', isActive: false });
    tx.tenant.update.mockResolvedValue(tenant);

    await service.update('t1', { name: 'Renamed', isActive: false } as never, 'u1');

    expect(tx.promotion.updateMany).not.toHaveBeenCalled();
  });

  it('throws when updating a missing tenant', async () => {
    tx.tenant.findUnique.mockResolvedValue(null);

    await expect(service.update('missing', {} as never, 'u1')).rejects.toThrow(
      NotFoundException,
    );
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it('returns the tenant untouched when it is already inactive on remove', async () => {
    tx.tenant.findUnique.mockResolvedValue({ ...tenant, isActive: false });

    const result = await service.remove('t1', 'u1');

    expect(result.isActive).toBe(false);
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.promotion.updateMany).not.toHaveBeenCalled();
  });

  it('deactivates the tenant and its promotions on remove', async () => {
    tx.tenant.findUnique.mockResolvedValue(tenant);
    tx.tenant.update.mockResolvedValue({ ...tenant, isActive: false });

    await service.remove('t1', 'u1');

    expect(tx.tenant.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { isActive: false },
    });
    expect(tx.promotion.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 't1', isActive: true, deletedAt: null },
      data: { isActive: false, updatedById: 'u1' },
    });
  });

  it('throws when removing a missing tenant', async () => {
    tx.tenant.findUnique.mockResolvedValue(null);

    await expect(service.remove('missing', 'u1')).rejects.toThrow(NotFoundException);
  });
});