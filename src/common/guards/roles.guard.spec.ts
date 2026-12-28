import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

function createContext(user?: { role: string; isSuperAdmin: boolean }): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  const reflector = {
    getAllAndOverride: jest.fn(),
  } as unknown as Reflector;
  const guard = new RolesGuard(reflector);

  beforeEach(() => jest.clearAllMocks());

  it('fails closed when @Roles() metadata is missing', () => {
    jest.mocked(reflector.getAllAndOverride).mockReturnValue(undefined);

    expect(guard.canActivate(createContext({ role: 'SUPER_ADMIN', isSuperAdmin: true }))).toBe(
      false,
    );
  });

  it('fails closed when @Roles() is empty', () => {
    jest.mocked(reflector.getAllAndOverride).mockReturnValue([]);

    expect(guard.canActivate(createContext({ role: 'MALL_ADMIN', isSuperAdmin: false }))).toBe(
      false,
    );
  });

  it('denies requests without an authenticated user', () => {
    jest.mocked(reflector.getAllAndOverride).mockReturnValue(['SUPER_ADMIN', 'MALL_ADMIN']);

    expect(guard.canActivate(createContext(undefined))).toBe(false);
  });

  it('allows only roles listed in metadata', () => {
    jest.mocked(reflector.getAllAndOverride).mockReturnValue(['SUPER_ADMIN', 'MALL_ADMIN']);

    expect(guard.canActivate(createContext({ role: 'MALL_ADMIN', isSuperAdmin: false }))).toBe(
      true,
    );
    expect(guard.canActivate(createContext({ role: 'ANALYTICS_VIEWER', isSuperAdmin: false }))).toBe(
      false,
    );
  });

  it('allows verified super admin bypass', () => {
    jest.mocked(reflector.getAllAndOverride).mockReturnValue(['SUPER_ADMIN']);

    expect(guard.canActivate(createContext({ role: 'SUPER_ADMIN', isSuperAdmin: true }))).toBe(true);
  });
});
