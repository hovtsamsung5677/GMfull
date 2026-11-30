import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SystemSettingsService } from './system-settings.service';

describe('SystemSettingsService', () => {
  const prisma = {
    systemSetting: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
    },
  };

  const service = new SystemSettingsService(prisma as unknown as PrismaService);

  const record = {
    id: 's1',
    key: 'theme',
    value: { primary: '#000' },
    description: 'Theme config',
    isPublic: true,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  };

  beforeEach(() => jest.clearAllMocks());

  it('maps a record to the response shape', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([record]);

    const result = await service.find({});

    expect(result).toEqual([
      {
        id: 's1',
        key: 'theme',
        value: { primary: '#000' },
        description: 'Theme config',
        isPublic: true,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
    ]);
  });

  it('falls back to an empty object when value is null', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([{ ...record, value: null }]);

    const result = await service.find({});

    expect(result[0].value).toEqual({});
    expect(result[0].description).toBe('Theme config');
  });

  it('filters by keyPrefix and isPublic', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([]);

    await service.find({ keyPrefix: 'ui.', isPublic: false });

    expect(prisma.systemSetting.findMany).toHaveBeenCalledWith({
      where: { key: { startsWith: 'ui.' }, isPublic: false },
      orderBy: [{ key: 'asc' }],
    });
  });

  it('omits pagination when neither page nor limit is provided', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([]);

    await service.find({});

    const arg = prisma.systemSetting.findMany.mock.calls[0][0] as unknown as Record<
      string,
      unknown
    >;
    expect(arg).not.toHaveProperty('skip');
    expect(arg).not.toHaveProperty('take');
  });

  it('computes skip/take from page and limit with safe defaults', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([]);

    await service.find({ page: 3, limit: 25 });

    expect(prisma.systemSetting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 50, take: 25 }),
    );
  });

  it('clamps invalid pagination values to at least 1', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([]);

    await service.find({ page: 0, limit: 0 });

    expect(prisma.systemSetting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 1 }),
    );
  });

  it('findPublic delegates to find with isPublic=true', async () => {
    prisma.systemSetting.findMany.mockResolvedValue([]);

    await service.findPublic();

    expect(prisma.systemSetting.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isPublic: true } }),
    );
  });

  it('upserts with provided values', async () => {
    prisma.systemSetting.upsert.mockResolvedValue(record);

    const result = await service.upsert({
      key: 'theme',
      value: { primary: '#000' },
      description: 'Theme config',
      isPublic: true,
    } as never);

    const arg = prisma.systemSetting.upsert.mock.calls[0][0] as unknown as {
      where: { key: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(arg.where).toEqual({ key: 'theme' });
    expect(arg.update).toEqual({
      value: { primary: '#000' },
      description: 'Theme config',
      isPublic: true,
    });
    expect(arg.create).toEqual({
      key: 'theme',
      value: { primary: '#000' },
      description: 'Theme config',
      isPublic: true,
    });
    expect(result.key).toBe('theme');
  });

  it('defaults value to {} and isPublic to false on upsert', async () => {
    prisma.systemSetting.upsert.mockResolvedValue({ ...record, value: null, isPublic: false });

    await service.upsert({ key: 'flags' } as never);

    const arg = prisma.systemSetting.upsert.mock.calls[0][0] as unknown as {
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(arg.update).toEqual({ value: {}, description: undefined, isPublic: false });
    expect(arg.create).toEqual({
      key: 'flags',
      value: {},
      description: undefined,
      isPublic: false,
    });
  });

  it('throws when removing a missing setting', async () => {
    prisma.systemSetting.findUnique.mockResolvedValue(null);

    await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
    expect(prisma.systemSetting.delete).not.toHaveBeenCalled();
  });

  it('deletes and returns an existing setting', async () => {
    prisma.systemSetting.findUnique.mockResolvedValue(record);
    prisma.systemSetting.delete.mockResolvedValue(record);

    const result = await service.remove('theme');

    expect(prisma.systemSetting.delete).toHaveBeenCalledWith({ where: { key: 'theme' } });
    expect(result.id).toBe('s1');
  });

  it('returns null from getJson when the key is absent', async () => {
    prisma.systemSetting.findUnique.mockResolvedValue(null);

    await expect(service.getJson('missing')).resolves.toBeNull();
  });

  it('returns the stored value from getJson', async () => {
    prisma.systemSetting.findUnique.mockResolvedValue({ value: { a: 1 } });

    await expect(service.getJson('theme')).resolves.toEqual({ a: 1 });
  });

  it('returns null from getJson when the stored value is null', async () => {
    prisma.systemSetting.findUnique.mockResolvedValue({ value: null });

    await expect(service.getJson('theme')).resolves.toBeNull();
  });
});