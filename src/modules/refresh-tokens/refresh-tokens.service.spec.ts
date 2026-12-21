import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RefreshTokensService, parseDurationMs } from './refresh-tokens.service';

function createConfig(refreshExpiresIn = '7d'): ConfigService {
  return {
    get: jest.fn((key: string) =>
      key === 'app' ? { jwt: { refreshExpiresIn } } : undefined,
    ),
  } as unknown as ConfigService;
}

describe('RefreshTokensService', () => {
  const now = new Date('2026-12-21T12:00:00.000Z');

  function createService() {
    const tx = {
      refreshToken: {
        updateMany: jest.fn(),
        create: jest.fn(),
      },
    };
    const prisma = {
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
      ),
    };
    const service = new RefreshTokensService(prisma as never, createConfig());
    return { service, prisma, tx };
  }

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('stores only a SHA-256 digest of the token', async () => {
    const { service, prisma } = createService();
    prisma.refreshToken.create.mockImplementation(async ({ data }) => ({
      id: 'rt1',
      ...data,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    }));

    const created = await service.create('user-1', {});

    const storedToken = prisma.refreshToken.create.mock.calls[0][0].data.token as string;
    expect(storedToken).toMatch(/^[a-f0-9]{64}$/);
    expect(storedToken).not.toBe(created.token);
    expect(created.token).toMatch(/^[a-f0-9]{64}$/);

    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      token: storedToken,
      userId: 'user-1',
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      revokedAt: null,
      userAgent: null,
      ip: null,
      createdAt: now,
      updatedAt: now,
    });

    await expect(service.validate(created.token)).resolves.toMatchObject({ userId: 'user-1' });
    expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({
      where: { token: storedToken },
    });
  });

  it('rejects a token that another request already rotated', async () => {
    const { service, prisma, tx } = createService();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      token: 'hash',
      userId: 'user-1',
      expiresAt: new Date(now.getTime() + 60_000),
      revokedAt: null,
      userAgent: null,
      ip: null,
      createdAt: now,
      updatedAt: now,
    });
    tx.refreshToken.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.rotate('raw-token', {})).rejects.toThrow(UnauthorizedException);
    expect(tx.refreshToken.create).not.toHaveBeenCalled();
  });

  it('atomically revokes the old token and stores the digest of the new one', async () => {
    const { service, prisma, tx } = createService();
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt1',
      token: 'hash',
      userId: 'user-1',
      expiresAt: new Date(now.getTime() + 60_000),
      revokedAt: null,
      userAgent: null,
      ip: null,
      createdAt: now,
      updatedAt: now,
    });
    tx.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    tx.refreshToken.create.mockImplementation(async ({ data }) => ({
      id: 'rt2',
      ...data,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
    }));

    const rotated = await service.rotate('raw-token', {});

    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { id: 'rt1', revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    const storedToken = tx.refreshToken.create.mock.calls[0][0].data.token as string;
    expect(storedToken).toMatch(/^[a-f0-9]{64}$/);
    expect(storedToken).not.toBe(rotated.token);
  });

  it('parses duration strings and falls back on invalid input', () => {
    expect(parseDurationMs('15m', 1)).toBe(15 * 60_000);
    expect(parseDurationMs('2h', 1)).toBe(2 * 3_600_000);
    expect(parseDurationMs('30', 1)).toBe(30_000);
    expect(parseDurationMs('oops', 42)).toBe(42);
  });
});
