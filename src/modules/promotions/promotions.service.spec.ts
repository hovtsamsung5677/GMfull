import { BadRequestException } from '@nestjs/common';
import { PromotionsService } from './promotions.service';

function makePrisma() {
  return {
    promotion: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    store: { findUnique: jest.fn() },
    tenant: { findUnique: jest.fn() },
    fileAsset: { findUnique: jest.fn() },
  };
}

const activeStore = {
  id: 'store-1',
  tenantId: 'tenant-1',
  isActive: true,
  isVisible: true,
};

const activeTenant = { id: 'tenant-1', isActive: true };

const baseDto = {
  title: 'Sale',
  slug: 'sale',
  isActive: true,
  sortOrder: 0,
  startsAt: '2030-01-01T00:00:00.000Z',
  endsAt: '2030-01-31T00:00:00.000Z',
};

describe('PromotionsService tenant handling', () => {
  it('derives tenant from store when create receives tenantId: null', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue(null);
    prisma.store.findUnique.mockResolvedValue(activeStore);
    prisma.tenant.findUnique.mockResolvedValue(activeTenant);
    prisma.promotion.create.mockResolvedValue({ id: 'promo-1' });

    const service = new PromotionsService(prisma as never);

    await service.create(
      { ...baseDto, storeId: 'store-1', tenantId: null },
      'user-1',
      false,
    );

    expect(prisma.promotion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          storeId: 'store-1',
          tenantId: 'tenant-1',
        }),
      }),
    );
  });

  it('allows a non-super-admin to patch a promotion without resending tenantId', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue({
      id: 'promo-1',
      title: 'Sale',
      startsAt: new Date('2030-01-01T00:00:00.000Z'),
      endsAt: new Date('2030-01-31T00:00:00.000Z'),
      storeId: 'store-1',
      tenantId: 'tenant-1',
      imageAssetId: null,
      isActive: true,
    });
    prisma.store.findUnique.mockResolvedValue(activeStore);
    prisma.tenant.findUnique.mockResolvedValue(activeTenant);
    prisma.promotion.update.mockResolvedValue({ id: 'promo-1' });

    const service = new PromotionsService(prisma as never);

    await service.update('promo-1', { title: 'Updated' }, 'user-1', false);

    expect(prisma.promotion.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: 'Updated',
          storeId: 'store-1',
          tenantId: 'tenant-1',
        }),
      }),
    );
  });

  it('still rejects an explicit tenantId from a non-super-admin', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue(null);

    const service = new PromotionsService(prisma as never);

    await expect(
      service.create(
        { ...baseDto, storeId: 'store-1', tenantId: 'tenant-1' },
        'user-1',
        false,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an active promotion without dates', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue(null);

    const service = new PromotionsService(prisma as never);

    await expect(
      service.create(
        { ...baseDto, storeId: 'store-1', startsAt: null, endsAt: null },
        'user-1',
        false,
      ),
    ).rejects.toThrow('Active promotion requires startsAt and endsAt');
  });

  it('allows an inactive promotion without dates', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue(null);
    prisma.promotion.create.mockResolvedValue({ id: 'promo-draft' });

    const service = new PromotionsService(prisma as never);

    await expect(
      service.create(
        {
          ...baseDto,
          storeId: null,
          tenantId: null,
          isActive: false,
          startsAt: null,
          endsAt: null,
        },
        'user-1',
        false,
      ),
    ).resolves.toEqual({ id: 'promo-draft' });
  });

  it('rejects activating a promotion that has no dates', async () => {
    const prisma = makePrisma();
    prisma.promotion.findFirst.mockResolvedValue({
      id: 'promo-1',
      title: 'Sale',
      startsAt: null,
      endsAt: null,
      storeId: 'store-1',
      tenantId: 'tenant-1',
      imageAssetId: null,
      isActive: false,
    });
    prisma.store.findUnique.mockResolvedValue(activeStore);
    prisma.tenant.findUnique.mockResolvedValue(activeTenant);

    const service = new PromotionsService(prisma as never);

    await expect(
      service.update('promo-1', { isActive: true }, 'user-1', false),
    ).rejects.toThrow('Active promotion requires startsAt and endsAt');
  });
});
