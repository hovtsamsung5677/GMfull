import { NotFoundException } from '@nestjs/common';
import { StoresService } from './stores.service';

function makePrisma() {
  return {
    tenant: { findUnique: jest.fn() },
    category: { findUnique: jest.fn() },
    floor: { findUnique: jest.fn() },
    fileAsset: { findUnique: jest.fn() },
    store: { findFirst: jest.fn() },
  };
}

describe('StoresService create validation', () => {
  it('requires name, category, floor and tenant for a super-admin store', async () => {
    const prisma = makePrisma();
    const service = new StoresService(prisma as never);

    await expect(service.create({ name: '  ' } as never, true)).rejects.toThrow(
      'Store name is required',
    );
    await expect(service.create({ name: 'Store' } as never, true)).rejects.toThrow(
      'Store categoryId is required',
    );
    await expect(
      service.create({ name: 'Store', categoryId: 'cat-1' } as never, true),
    ).rejects.toThrow('Store floorId is required');
    await expect(
      service.create(
        { name: 'Store', categoryId: 'cat-1', floorId: 'floor-1' } as never,
        true,
      ),
    ).rejects.toThrow('Store tenantId is required');
  });

  it('rejects unknown references before creating a store', async () => {
    const prisma = makePrisma();
    prisma.tenant.findUnique.mockResolvedValue(null);
    const service = new StoresService(prisma as never);

    await expect(
      service.create(
        { name: 'Store', categoryId: 'cat-1', floorId: 'floor-1', tenantId: 'tenant-1' } as never,
        true,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
