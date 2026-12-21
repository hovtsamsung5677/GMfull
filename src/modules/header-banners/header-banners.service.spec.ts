import { BadRequestException } from '@nestjs/common';
import { HeaderBannersService } from './header-banners.service';

function makePrisma() {
  return {
    headerBanner: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    $transaction: jest.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    store: { findUnique: jest.fn() },
  };
}

describe('HeaderBannersService active banner media requirement', () => {
  it('rejects creating an active banner without media', async () => {
    const prisma = makePrisma();
    const service = new HeaderBannersService(prisma as never);

    await expect(
      service.create({ title: 'Sale', isActive: true, sortOrder: 0 } as never, 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.headerBanner.create).not.toHaveBeenCalled();
  });

  it('allows creating an inactive banner without media', async () => {
    const prisma = makePrisma();
    prisma.headerBanner.create.mockResolvedValue({
      id: 'banner-1',
      title: 'Draft',
      subtitle: null,
      linkUrl: null,
      placement: 'HOME_TOP',
      isActive: false,
      sortOrder: 0,
      asset: null,
      targetStore: null,
      createdAt: new Date('2030-01-01T00:00:00.000Z'),
      updatedAt: new Date('2030-01-01T00:00:00.000Z'),
    });
    const service = new HeaderBannersService(prisma as never);

    await expect(
      service.create({ title: 'Draft', isActive: false, sortOrder: 0 } as never, 'user-1'),
    ).resolves.toEqual(expect.objectContaining({ id: 'banner-1' }));
  });

  it('rejects activating a banner that has no asset', async () => {
    const prisma = makePrisma();
    prisma.headerBanner.findFirst.mockResolvedValue({
      id: 'banner-1',
      title: 'Banner',
      isActive: false,
      assetId: null,
      sortOrder: 0,
    });
    const service = new HeaderBannersService(prisma as never);

    await expect(
      service.update('banner-1', { isActive: true } as never, 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists soft-deleted banners so they can be restored from admin', async () => {
    const prisma = makePrisma();
    prisma.headerBanner.findMany.mockResolvedValue([]);
    prisma.headerBanner.count.mockResolvedValue(0);
    const service = new HeaderBannersService(prisma as never);

    await service.findAll({ page: 1, limit: 20 } as never);

    expect(prisma.headerBanner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
    expect(prisma.headerBanner.count).toHaveBeenCalledWith({ where: {} });
  });

  it('restores a soft-deleted banner when it is made active', async () => {
    const prisma = makePrisma();
    const deletedAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.headerBanner.findFirst.mockResolvedValue({
      id: 'deleted-banner',
      title: 'Old',
      subtitle: null,
      linkUrl: null,
      assetId: 'asset-1',
      isActive: false,
      sortOrder: 0,
      placement: 'HEADER',
      deletedAt,
      createdAt: deletedAt,
      updatedAt: deletedAt,
    });
    prisma.headerBanner.update.mockResolvedValue({
      id: 'deleted-banner',
      title: 'Old',
      subtitle: null,
      linkUrl: null,
      assetId: 'asset-1',
      isActive: true,
      sortOrder: 0,
      placement: 'HEADER',
      deletedAt: null,
      asset: null,
      targetStore: null,
      createdAt: deletedAt,
      updatedAt: deletedAt,
    });
    const service = new HeaderBannersService(prisma as never);

    await expect(
      service.update('deleted-banner', { isActive: true } as never, 'user-1'),
    ).resolves.toMatchObject({ id: 'deleted-banner', deletedAt: null });
    expect(prisma.headerBanner.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isActive: true, deletedAt: null }),
      }),
    );
  });

  it('keeps a soft-deleted banner deleted when it is saved inactive', async () => {
    const prisma = makePrisma();
    const deletedAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.headerBanner.findFirst.mockResolvedValue({
      id: 'deleted-banner',
      title: 'Old',
      subtitle: null,
      linkUrl: null,
      assetId: 'asset-1',
      isActive: false,
      sortOrder: 0,
      placement: 'HEADER',
      deletedAt,
      createdAt: deletedAt,
      updatedAt: deletedAt,
    });
    prisma.headerBanner.update.mockResolvedValue({
      id: 'deleted-banner',
      title: 'Old',
      subtitle: null,
      linkUrl: null,
      assetId: 'asset-1',
      isActive: false,
      sortOrder: 0,
      placement: 'HEADER',
      deletedAt,
      asset: null,
      targetStore: null,
      createdAt: deletedAt,
      updatedAt: deletedAt,
    });
    const service = new HeaderBannersService(prisma as never);

    await service.update('deleted-banner', { title: 'Still old' } as never, 'user-1');

    const data = prisma.headerBanner.update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty('deletedAt');
  });
});
