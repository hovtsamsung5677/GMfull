import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CategoriesService } from './categories.service';

describe('CategoriesService', () => {
  const prisma = {
    category: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const service = new CategoriesService(prisma as unknown as PrismaService);

  const category = {
    id: 'c1',
    name: 'Fashion',
    slug: 'fashion',
    description: 'Clothing',
    icon: 'shirt',
    sortOrder: 0,
    isActive: true,
  };

  beforeEach(() => jest.clearAllMocks());

  it('public listing always filters active categories', async () => {
    prisma.category.findMany.mockResolvedValue([category]);

    const result = await service.findPublic({} as never);

    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      skip: 0,
      take: 20,
    });
    expect(result).toEqual([category]);
  });

  it('admin listing respects the isActive filter', async () => {
    prisma.category.findMany.mockResolvedValue([]);

    await service.findAdmin({ isActive: false, page: 2, limit: 10 } as never);

    expect(prisma.category.findMany).toHaveBeenCalledWith({
      where: { isActive: false },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      skip: 10,
      take: 10,
    });
  });

  it('combines floorId and search filters', async () => {
    prisma.category.findMany.mockResolvedValue([]);

    await service.findAdmin({ floorId: 'f1', search: 'food' } as never);

    const arg = prisma.category.findMany.mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
    };
    expect(arg.where).toEqual({
      OR: [{ stores: { some: { floorId: 'f1' } } }, { mapObjects: { some: { floorId: 'f1' } } }],
      AND: [
        {
          OR: [
            { name: { contains: 'food', mode: 'insensitive' } },
            { slug: { contains: 'food', mode: 'insensitive' } },
            { description: { contains: 'food', mode: 'insensitive' } },
          ],
        },
      ],
    });
  });

  it('throws when a public category is missing or inactive', async () => {
    prisma.category.findFirst.mockResolvedValue(null);

    await expect(service.findPublicOne('missing')).rejects.toThrow(NotFoundException);
    expect(prisma.category.findFirst).toHaveBeenCalledWith({
      where: { id: 'missing', isActive: true },
    });
  });

  it('creates a category with defaults and a slug derived from the name', async () => {
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.category.create.mockResolvedValue(category);

    const result = await service.create({ name: 'Fashion', description: 'Clothing' } as never);

    const arg = prisma.category.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data).toEqual(
      expect.objectContaining({
        name: 'Fashion',
        slug: 'fashion',
        sortOrder: 0,
        isActive: true,
      }),
    );
    expect(result.slug).toBe('fashion');
  });

  it('appends a counter when the generated slug is taken', async () => {
    prisma.category.findUnique
      .mockResolvedValueOnce({ id: 'c1' })
      .mockResolvedValueOnce({ id: 'c2' })
      .mockResolvedValueOnce(null);
    prisma.category.create.mockResolvedValue({ ...category, slug: 'fashion-3' });

    const result = await service.create({ name: 'Fashion' } as never);

    expect(result.slug).toBe('fashion-3');
  });

  it('rejects an explicit slug that already exists', async () => {
    prisma.category.findFirst.mockResolvedValue({ id: 'c9' });

    await expect(
      service.create({ name: 'Fashion', slug: 'fashion' } as never),
    ).rejects.toThrow(ConflictException);
    expect(prisma.category.create).not.toHaveBeenCalled();
  });

  it('maps a unique constraint violation to ConflictException', async () => {
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.category.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );

    await expect(service.create({ name: 'Fashion' } as never)).rejects.toThrow(
      ConflictException,
    );
  });

  it('soft-deletes by setting isActive=false', async () => {
    prisma.category.findUnique.mockResolvedValue({ id: 'c1' });
    prisma.category.update.mockResolvedValue({ ...category, isActive: false });

    const result = await service.remove('c1');

    expect(prisma.category.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { isActive: false },
    });
    expect(result.isActive).toBe(false);
  });

  it('throws when removing a missing category', async () => {
    prisma.category.findUnique.mockResolvedValue(null);

    await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
    expect(prisma.category.update).not.toHaveBeenCalled();
  });
});