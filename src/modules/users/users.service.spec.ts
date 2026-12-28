import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { UsersService } from './users.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn(async () => 'hashed-password'),
}));

describe('UsersService', () => {
  const prisma = {
    user: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    role: {
      findUnique: jest.fn(),
    },
    refreshToken: {
      updateMany: jest.fn(),
    },
  };

  const service = new UsersService(prisma as unknown as PrismaService);

  const role = {
    id: 'r1',
    name: 'MALL_ADMIN',
    description: 'Mall admin',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };

  const user = {
    id: 'u1',
    email: 'user@example.com',
    passwordHash: 'hashed-password',
    name: 'Ivan Petrov',
    phone: '+7999',
    isActive: true,
    lastLoginAt: null,
    roleId: 'r1',
    role,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  };

  beforeEach(() => jest.clearAllMocks());

  it('returns all users ordered by creation date descending', async () => {
    prisma.user.findMany.mockResolvedValue([user]);

    const result = await service.findAll();

    expect(prisma.user.findMany).toHaveBeenCalledWith({
      include: { role: true },
      orderBy: { createdAt: 'desc' },
    });
    expect(result[0].role).toEqual({
      id: 'r1',
      name: 'MALL_ADMIN',
      description: 'Mall admin',
    });
    expect(result[0]).not.toHaveProperty('passwordHash');
  });

  it('throws when a user is not found', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toThrow(NotFoundException);
  });

  it('creates a user with a lowercased email and hashed password', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.user.create.mockResolvedValue(user);

    const result = await service.create({
      email: 'User@Example.COM',
      password: 'plain',
      fullName: 'Ivan Petrov',
      phone: '+7999',
      roleId: 'r1',
    } as never);

    const arg = prisma.user.create.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.email).toBe('user@example.com');
    expect(arg.data.passwordHash).toBe('hashed-password');
    expect(arg.data.name).toBe('Ivan Petrov');
    expect(arg.data.isActive).toBe(true);
    expect(result.id).toBe('u1');
  });

  it('throws when the role does not exist on create', async () => {
    prisma.role.findUnique.mockResolvedValue(null);

    await expect(
      service.create({
        email: 'user@example.com',
        password: 'plain',
        fullName: 'Ivan',
        roleId: 'missing',
      } as never),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('maps a duplicate email to ConflictException', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.user.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );

    await expect(
      service.create({
        email: 'user@example.com',
        password: 'plain',
        fullName: 'Ivan',
        roleId: 'r1',
      } as never),
    ).rejects.toThrow(ConflictException);
  });

  it('rethrows unknown prisma errors', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'r1' });
    prisma.user.create.mockRejectedValue(new Error('boom'));

    await expect(
      service.create({
        email: 'user@example.com',
        password: 'plain',
        fullName: 'Ivan',
        roleId: 'r1',
      } as never),
    ).rejects.toThrow('boom');
  });

  it('updates without touching the password when it is omitted', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    prisma.user.update.mockResolvedValue({ ...user, name: 'New Name' });

    await service.update('u1', { fullName: 'New Name' } as never);

    const arg = prisma.user.update.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.passwordHash).toBeUndefined();
    expect(arg.data.name).toBe('New Name');
    expect(arg.data.email).toBeUndefined();
  });

  it('hashes a new password and lowercases the email on update', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    prisma.user.update.mockResolvedValue(user);

    await service.update('u1', { password: 'new-secret', email: 'NEW@Example.com' } as never);

    const arg = prisma.user.update.mock.calls[0][0] as unknown as {
      data: Record<string, unknown>;
    };
    expect(arg.data.passwordHash).toBe('hashed-password');
    expect(arg.data.email).toBe('new@example.com');
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('does not revoke sessions on a plain profile update', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1', roleId: 'r1' });
    prisma.user.update.mockResolvedValue(user);

    await service.update('u1', { fullName: 'Only Name' } as never);

    expect(prisma.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('validates the role when it changes on update', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    prisma.role.findUnique.mockResolvedValue(null);

    await expect(service.update('u1', { roleId: 'missing' } as never)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('throws when updating a missing user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.update('missing', {} as never)).rejects.toThrow(NotFoundException);
  });

  it('deletes an existing user', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u1' });
    prisma.user.delete.mockResolvedValue(user);

    const result = await service.remove('u1');

    expect(prisma.user.delete).toHaveBeenCalledWith({
      where: { id: 'u1' },
      include: { role: true },
    });
    expect(result.id).toBe('u1');
  });


  it('prevents deleting your own account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      roleId: 'r-super',
      isActive: true,
      role: { name: 'SUPER_ADMIN' },
    });

    await expect(service.remove('u1', 'u1')).rejects.toThrow(BadRequestException);
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('prevents deleting the last active super administrator', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      roleId: 'r-super',
      isActive: true,
      role: { name: 'SUPER_ADMIN' },
    });
    prisma.user.count.mockResolvedValue(0);

    await expect(service.remove('u1', 'other-admin')).rejects.toThrow(BadRequestException);
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('allows deleting a super administrator when another active one exists', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      roleId: 'r-super',
      isActive: true,
      role: { name: 'SUPER_ADMIN' },
    });
    prisma.user.count.mockResolvedValue(1);
    prisma.user.delete.mockResolvedValue({ ...user, role: { ...role, name: 'SUPER_ADMIN' } });

    const result = await service.remove('u1', 'other-admin');

    expect(result.id).toBe('u1');
    expect(prisma.user.delete).toHaveBeenCalled();
  });

  it('prevents deactivating or demoting your own account', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      roleId: 'r-super',
      isActive: true,
      role: { name: 'SUPER_ADMIN' },
    });

    await expect(service.update('u1', { isActive: false }, 'u1')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('prevents deactivating or demoting the last active super administrator', async () => {
    prisma.role.findUnique.mockResolvedValue({ id: 'r-mall', name: 'MALL_ADMIN' });
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      roleId: 'r-super',
      isActive: true,
      role: { name: 'SUPER_ADMIN' },
    });
    prisma.user.count.mockResolvedValue(0);

    await expect(service.update('u1', { roleId: 'r-mall' }, 'other-admin')).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('looks up users by email case-insensitively', async () => {
    prisma.user.findUnique.mockResolvedValue(user);

    await service.findByEmailForAuth('USER@example.com');

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'user@example.com' },
      include: { role: true },
    });
  });

  it('builds an auth user with the super admin flag', () => {
    const authUser = service.toAuthUser(user);

    expect(authUser).toEqual({
      id: 'u1',
      email: 'user@example.com',
      fullName: 'Ivan Petrov',
      role: 'MALL_ADMIN',
      isSuperAdmin: false,
    });

    expect(
      service.toAuthUser({ ...user, role: { ...role, name: 'SUPER_ADMIN' } }).isSuperAdmin,
    ).toBe(true);
  });

  it('updates lastLoginAt with a fresh date', async () => {
    prisma.user.update.mockResolvedValue(user);

    const before = Date.now();
    await service.updateLastLoginAt('u1');
    const after = Date.now();

    const arg = prisma.user.update.mock.calls[0][0] as unknown as {
      where: { id: string };
      data: { lastLoginAt: Date };
    };
    expect(arg.where).toEqual({ id: 'u1' });
    expect(arg.data.lastLoginAt).toBeInstanceOf(Date);
    expect(arg.data.lastLoginAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(arg.data.lastLoginAt.getTime()).toBeLessThanOrEqual(after);
  });
});