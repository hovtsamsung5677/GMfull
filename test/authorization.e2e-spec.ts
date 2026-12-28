import { INestApplication, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { PrismaService } from '../src/database/prisma.service';
import { createE2EApp } from './e2e-helpers';

interface RouteInfo {
  method: string;
  requestMethod: RequestMethod;
  rawPath: string;
  testPath: string;
  guards: unknown[];
  roles: string[];
}

const KNOWN_ROLES = [
  'SUPER_ADMIN',
  'MALL_ADMIN',
  'CONTENT_MANAGER',
  'ADS_MANAGER',
  'ANALYTICS_VIEWER',
];

const PUBLIC_MUTATIONS = new Set([
  'POST /api/auth/login',
  'POST /api/auth/refresh',
  'POST /api/auth/logout',
  'POST /api/auth/logout-all',
  'POST /api/public/analytics/events',
  'POST /api/public/ads/events',
  'POST /api/public/panels/:id/heartbeat',
  'POST /api/public/shared-routes',
]);

const ROLE_PASSWORD = 'E2ERolePass12345!';

function collectRoutes(app: INestApplication): RouteInfo[] {
  const modules = app.get(ModulesContainer);
  const routes: RouteInfo[] = [];

  for (const moduleRef of modules.values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      const metatype = wrapper.metatype;
      if (!metatype) continue;

      const controllerPath = String(Reflect.getMetadata(PATH_METADATA, metatype) ?? '');
      const classGuards = (Reflect.getMetadata(GUARDS_METADATA, metatype) ?? []) as unknown[];
      const classRoles = (Reflect.getMetadata(ROLES_KEY, metatype) ?? undefined) as
        | string[]
        | undefined;
      const prototype = metatype.prototype as Record<string, unknown>;

      for (const propertyName of Object.getOwnPropertyNames(prototype)) {
        if (propertyName === 'constructor') continue;
        const handler = prototype[propertyName];
        if (typeof handler !== 'function') continue;

        const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as
          | RequestMethod
          | undefined;
        if (methodPath === undefined || requestMethod === undefined) continue;

        const methodGuards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
        const methodRoles = Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined;
        const pathParts = [controllerPath, String(methodPath)]
          .map((part) => part.replace(/^\/+|\/+$/g, ''))
          .filter(Boolean);
        const rawPath = ['api', ...pathParts].join('/').replace(/^/, '/');

        routes.push({
          method: RequestMethod[requestMethod],
          requestMethod,
          rawPath,
          testPath: rawPath.replace(/:[^/]+/g, 'test-id'),
          guards: [...classGuards, ...methodGuards],
          roles: methodRoles ?? classRoles ?? [],
        });
      }
    }
  }

  return routes;
}

function hasGuard(route: RouteInfo, guard: unknown): boolean {
  return route.guards.includes(guard);
}

function isProtected(route: RouteInfo): boolean {
  return hasGuard(route, JwtAuthGuard) || hasGuard(route, RolesGuard);
}

function isAdminRoute(route: RouteInfo): boolean {
  return route.rawPath.startsWith('/api/admin/') || route.rawPath.includes('/admin/');
}

function isMutation(route: RouteInfo): boolean {
  return [RequestMethod.POST, RequestMethod.PATCH, RequestMethod.PUT, RequestMethod.DELETE].includes(
    route.requestMethod,
  );
}

describe('Authorization matrix (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: RouteInfo[];

  const runId = `${Date.now()}-${process.pid}`;
  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];
  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};

  async function getOrCreateRole(name: string): Promise<string> {
    const existing = await prisma.role.findUnique({ where: { name }, select: { id: true } });
    if (existing) return existing.id;
    const created = await prisma.role.create({
      data: { name, description: `Authorization e2e ${runId}` },
      select: { id: true },
    });
    createdRoleIds.push(created.id);
    return created.id;
  }

  async function createUserWithRole(roleName: string, label: string): Promise<string> {
    const roleId = await getOrCreateRole(roleName);
    const user = await prisma.user.create({
      data: {
        email: `authz-${label}-${runId}@greenmall.local`,
        passwordHash: await bcrypt.hash(ROLE_PASSWORD, 10),
        name: `Authz ${label}`,
        roleId,
        isActive: true,
      },
      select: { id: true, email: true },
    });
    createdUserIds.push(user.id);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: user.email, password: ROLE_PASSWORD })
      .expect(201);

    tokens[roleName] = login.body.accessToken as string;
    userIds[roleName] = user.id;
    return user.id;
  }

  beforeAll(async () => {
    const created = await createE2EApp();
    app = created.app;
    prisma = created.prisma;
    routes = collectRoutes(app);

    for (const role of KNOWN_ROLES) {
      await createUserWithRole(role, role.toLowerCase());
    }
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      if (createdRoleIds.length > 0) {
        await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
      }
      await prisma.auditLog.deleteMany({ where: { actorEmail: { contains: runId } } });
    } finally {
      await app.close();
    }
  });

  it('discovers admin and protected legacy routes', () => {
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.some((route) => route.rawPath === '/api/admin/users')).toBe(true);
    expect(routes.some((route) => route.rawPath === '/api/admin/backups/full')).toBe(true);
    expect(routes.some((route) => route.rawPath === '/api/public/map-objects')).toBe(true);
  });

  it('protects every admin and mutating route with JWT + RolesGuard and explicit roles', () => {
    const violations: string[] = [];

    for (const route of routes) {
      const mutation = isMutation(route);
      const key = `${route.method} ${route.rawPath}`;
      const isPublicMutation = PUBLIC_MUTATIONS.has(key);

      if (isAdminRoute(route) || (mutation && !isPublicMutation)) {
        if (!hasGuard(route, JwtAuthGuard)) {
          violations.push(`${key}: missing JwtAuthGuard`);
        }
        if (!hasGuard(route, RolesGuard)) {
          violations.push(`${key}: missing RolesGuard`);
        }
        if (route.roles.length === 0) {
          violations.push(`${key}: missing @Roles metadata`);
        }
        for (const role of route.roles) {
          if (!KNOWN_ROLES.includes(role)) {
            violations.push(`${key}: unknown role ${role}`);
          }
        }
      }

      if (mutation && !isPublicMutation && route.roles.includes('ANALYTICS_VIEWER')) {
        violations.push(`${key}: read-only ANALYTICS_VIEWER must not have write access`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('allows only the expected unauthenticated endpoints', () => {
    const publicRoutes = routes
      .filter((route) => !isProtected(route) && isMutation(route))
      .map((route) => `${route.method} ${route.rawPath}`);

    expect(new Set(publicRoutes)).toEqual(new Set(PUBLIC_MUTATIONS));
  });

  it('rejects every protected route without a token (401)', async () => {
    const protectedRoutes = routes.filter((route) => isProtected(route));
    expect(protectedRoutes.length).toBeGreaterThan(0);

    for (const route of protectedRoutes) {
      const agent = request(app.getHttpServer());
      const method = route.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
      const call = agent[method](route.testPath);
      const response = isMutation(route) ? await call.send({}) : await call;
      if (response.status !== 401) {
        throw new Error(`${route.method} ${route.rawPath} expected 401, got ${response.status}`);
      }
    }
  });

  it('returns 403 for every role/route combination outside its permission matrix', async () => {
    const nonSuperRoles = ['MALL_ADMIN', 'CONTENT_MANAGER', 'ADS_MANAGER', 'ANALYTICS_VIEWER'];
    // Routes guarded only by JwtAuthGuard (e.g. /auth/me) intentionally have no role restriction.
    const protectedRoutes = routes.filter((route) => hasGuard(route, RolesGuard));
    const violations: string[] = [];

    for (const role of nonSuperRoles) {
      for (const route of protectedRoutes) {
        if (route.roles.includes(role)) continue;

        const agent = request(app.getHttpServer());
        const method = route.method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
        const call = agent[method](route.testPath).set('Authorization', `Bearer ${tokens[role]}`);
        const response = isMutation(route) ? await call.send({}) : await call;

        if (response.status !== 403) {
          violations.push(
            `${role} ${route.method} ${route.rawPath}: expected 403, got ${response.status}`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('rejects super admin self-deletion and self-deactivation', async () => {
    const superId = userIds.SUPER_ADMIN;
    const auth = `Bearer ${tokens.SUPER_ADMIN}`;

    await request(app.getHttpServer())
      .patch(`/api/admin/users/${superId}`)
      .set('Authorization', auth)
      .send({ isActive: false })
      .expect(400);

    await request(app.getHttpServer())
      .delete(`/api/admin/users/${superId}`)
      .set('Authorization', auth)
      .expect(400);

    const stillActive = await prisma.user.findUnique({
      where: { id: superId },
      select: { isActive: true },
    });
    expect(stillActive?.isActive).toBe(true);
  });

  it('applies role changes from the database immediately to existing tokens', async () => {
    const userId = await createUserWithRole('ADS_MANAGER', 'role-switch');
    const auth = `Bearer ${tokens.ADS_MANAGER}`;
    const analyticsRoleId = await getOrCreateRole('ANALYTICS_VIEWER');

    await prisma.user.update({ where: { id: userId }, data: { roleId: analyticsRoleId } });

    await request(app.getHttpServer())
      .post('/api/admin/ad-slots')
      .set('Authorization', auth)
      .send({})
      .expect(403);
  });
});
