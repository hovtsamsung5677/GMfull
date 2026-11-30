import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { FloorsService } from './floors.service';

describe('FloorsService', () => {
  const prisma = {
    floor: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    fileAsset: {
      findUnique: jest.fn(),
    },
  };

  const service = new FloorsService(prisma as unknown as PrismaService);

  const floor = {
    id: 'f1',
    number: 1,
    name: 'First floor',
    description: null,
    sortOrder: 1,
    mapAssetId: null,
    modelAssetId: null,
    isActive: true,
    mapImageUrl: null,
    width: null,
    height: null,
    depth: null,
    unit: null,
    metadata: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  };

  beforeEach(() => jest.clearAllMocks());

  it('public listing hides isActive from the payload', async () => {
    prisma.floor.findMany.mockResolvedValue([floor]);

    const result = await service.findPublic({} as never);

    expect(prisma.floor.findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { number: 'asc' }],
      skip: 0,
      take: 20,
    });
    expect(result[0]).not.toHaveProperty('isActive');
    expect(result[0].id).toBe('f1');
  });

  it('admin listing keeps isActive and applies filters', async () => {
    prisma.floor.findMany.mockResolvedValue([]);

    await service.findAdmin({ isActive: false, floorId: 'f1', search: 'ground' } as never);

    const arg = prisma.floor.findMany.mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
    };
    expect(arg.where).toEqual({
      isActive: false,
      id: 'f1',
      OR: [
        { name: { contains: 'ground', mode: 'insensitive' } },
        { description: { contains: 'ground', mode: 'insensitive' } },
      ],
    });
  });

  it('defaults sortOrder to the floor number on create', async () => {
    prisma.floor.create.mockResolvedValue(floor);

    await service.create({ number: 1, name: 'First floor' } as never);

    const arg = prisma.floor.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.sortOrder).toBe(1);
    expect(arg.data.isActive).toBe(true);
  });

  it('keeps an explicit sortOrder on create', async () => {
    prisma.floor.create.mockResolvedValue(floor);

    await service.create({ number: 2, name: 'Second', sortOrder: 99 } as never);

    const arg = prisma.floor.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.sortOrder).toBe(99);
  });

  it('rejects a missing map asset on create', async () => {
    prisma.fileAsset.findUnique.mockResolvedValue(null);

    await expect(
      service.create({ number: 1, name: 'First', mapAssetId: 'a1' } as never),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.floor.create).not.toHaveBeenCalled();
  });

  it('rejects a missing model asset on create', async () => {
    prisma.fileAsset.findUnique.mockResolvedValue(null);

    await expect(
      service.create({ number: 1, name: 'First', modelAssetId: 'a2' } as never),
    ).rejects.toThrow('Model asset not found');
  });

  it('maps a duplicate floor number to ConflictException', async () => {
    prisma.floor.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );

    await expect(service.create({ number: 1, name: 'First' } as never)).rejects.toThrow(
      ConflictException,
    );
  });

  it('throws when updating a missing floor', async () => {
    prisma.floor.findUnique.mockResolvedValue(null);

    await expect(service.update('missing', {} as never)).rejects.toThrow(NotFoundException);
    expect(prisma.floor.update).not.toHaveBeenCalled();
  });

  it('soft-deletes by setting isActive=false', async () => {
    prisma.floor.findUnique.mockResolvedValue({ id: 'f1' });
    prisma.floor.update.mockResolvedValue({ ...floor, isActive: false });

    const result = await service.remove('f1');

    expect(prisma.floor.update).toHaveBeenCalledWith({
      where: { id: 'f1' },
      data: { isActive: false },
    });
    expect(result.isActive).toBe(false);
  });

  it('throws when a public floor is missing', async () => {
    prisma.floor.findFirst.mockResolvedValue(null);

    await expect(service.findPublicOne('missing')).rejects.toThrow(NotFoundException);
    expect(prisma.floor.findFirst).toHaveBeenCalledWith({
      where: { id: 'missing', isActive: true },
    });
  });
});