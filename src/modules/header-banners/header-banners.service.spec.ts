import { BadRequestException } from '@nestjs/common';
import { HeaderBannersService } from './header-banners.service';

function makePrisma() {
  return {
    headerBanner: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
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
});
