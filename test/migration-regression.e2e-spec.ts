import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  FileAssetKind,
  MapObjectType,
  Prisma,
  RouteDirection,
  RouteNodeType,
} from '../src/generated/prisma/client';
import { PrismaService } from '../src/database/prisma.service';
import {
  ADMIN_PASSWORD,
  AdminSession,
  createE2EApp,
  loginAsSuperAdmin,
  teardownE2EApp,
} from './e2e-helpers';

describe('Prisma 7 migration regression (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let session: AdminSession;
  let createdRole: boolean;

  const runId = `${Date.now()}-${process.pid}`;
  const prefix = `migration-e2e-${runId}`;

  const tenantIds: string[] = [];
  const floorIds: string[] = [];
  const assetIds: string[] = [];
  const storeIds: string[] = [];
  const mapObjectIds: string[] = [];
  const routeNodeIds: string[] = [];
  const routeEdgeIds: string[] = [];
  const sharedTokens: string[] = [];
  const bannerIds: string[] = [];
  const infrastructureIconIds: string[] = [];

  let floorId: string;
  let panoramaAssetId: string;
  let storeId: string;
  let hiddenStoreId: string;
  let fromNodeId: string;
  let anchorNodeId: string;
  let blockedNodeId: string;
  let evacuationStairId: string;
  let upperFloorId: string;
  let stairsUpLowerId: string;
  let stairsUpUpperId: string;
  let stairsDownLowerId: string;
  let stairsDownUpperId: string;

  beforeAll(async () => {
    const created = await createE2EApp();
    app = created.app;
    prisma = created.prisma;

    const auth = await loginAsSuperAdmin(app, prisma, runId);
    session = auth.session;
    createdRole = auth.createdRole;

    const tenant = await prisma.tenant.create({
      data: { name: `Migration E2E Tenant ${runId}`, isActive: true },
      select: { id: true },
    });
    tenantIds.push(tenant.id);
    const tenantId = tenant.id;

    const floor = await prisma.floor.create({
      data: {
        number: 90000 + Math.floor(Math.random() * 9000),
        name: `Migration E2E Floor ${runId}`,
        isActive: true,
      },
      select: { id: true },
    });
    floorId = floor.id;
    floorIds.push(floorId);

    const asset = await prisma.fileAsset.create({
      data: {
        filename: `${prefix}-panorama.jpg`,
        originalName: 'panorama.jpg',
        mimeType: 'image/jpeg',
        size: 4096,
        url: `https://example.test/${prefix}-panorama.jpg`,
        path: `private/${prefix}-panorama.jpg`,
        provider: 'migration-e2e-provider',
        kind: FileAssetKind.IMAGE,
        isActive: true,
      },
      select: { id: true },
    });
    panoramaAssetId = asset.id;
    assetIds.push(panoramaAssetId);

    const store = await prisma.store.create({
      data: {
        tenantId,
        floorId,
        name: `Migration E2E Store ${runId}`,
        slug: `${prefix}-store`,
        roomNumber: 'M-100',
        description: 'Store created by migration regression suite.',
        searchKeywords: 'migration keyword marker',
        workingHours: { mon: { start: '10:00', end: '22:00' } },
        panoramaAssetId,
        isActive: true,
        isVisible: true,
      },
      select: { id: true },
    });
    storeId = store.id;
    storeIds.push(storeId);

    const hiddenStore = await prisma.store.create({
      data: {
        tenantId,
        floorId,
        name: `Migration E2E Hidden Store ${runId}`,
        slug: `${prefix}-hidden-store`,
        isActive: true,
        isVisible: false,
      },
      select: { id: true },
    });
    hiddenStoreId = hiddenStore.id;
    storeIds.push(hiddenStoreId);

    const mapObject = await prisma.mapObject.create({
      data: {
        type: MapObjectType.STORE,
        name: `Migration E2E Map Object ${runId}`,
        floorId,
        storeId,
        isActive: true,
      },
      select: { id: true },
    });
    mapObjectIds.push(mapObject.id);

    const fromNode = await prisma.routeNode.create({
      data: {
        type: RouteNodeType.ROUTE_POINT,
        name: `Migration E2E From ${runId}`,
        floorId,
        x: 0,
        y: 0,
        isActive: true,
      },
      select: { id: true },
    });
    fromNodeId = fromNode.id;
    routeNodeIds.push(fromNodeId);

    const anchorNode = await prisma.routeNode.create({
      data: {
        type: RouteNodeType.STORE_ANCHOR,
        name: `Migration E2E Anchor ${runId}`,
        floorId,
        x: 10,
        y: 0,
        mapObjectId: mapObject.id,
        isActive: true,
      },
      select: { id: true },
    });
    anchorNodeId = anchorNode.id;
    routeNodeIds.push(anchorNodeId);

    const blockedNode = await prisma.routeNode.create({
      data: {
        type: RouteNodeType.ROUTE_POINT,
        name: `Migration E2E Blocked ${runId}`,
        floorId,
        x: 20,
        y: 0,
        isActive: true,
      },
      select: { id: true },
    });
    blockedNodeId = blockedNode.id;
    routeNodeIds.push(blockedNodeId);

    const openEdge = await prisma.routeEdge.create({
      data: {
        fromNodeId,
        toNodeId: anchorNodeId,
        floorId,
        distance: 10,
        weight: 10,
        isActive: true,
        isBidirectional: true,
      },
      select: { id: true },
    });
    routeEdgeIds.push(openEdge.id);

    const blockedEdge = await prisma.routeEdge.create({
      data: {
        fromNodeId,
        toNodeId: blockedNodeId,
        floorId,
        distance: 5,
        weight: 5,
        isActive: true,
        isBidirectional: true,
        metadata: { blocked: true },
      },
      select: { id: true },
    });
    routeEdgeIds.push(blockedEdge.id);

    const evacuationStair = await prisma.routeNode.create({
      data: {
        type: RouteNodeType.STAIRS,
        name: `Migration E2E Evacuation Stair ${runId}`,
        floorId,
        x: 30,
        y: 0,
        metadata: { isEvacuation: true },
        isActive: true,
      },
      select: { id: true },
    });
    evacuationStairId = evacuationStair.id;
    routeNodeIds.push(evacuationStairId);

    const stairEdge = await prisma.routeEdge.create({
      data: {
        fromNodeId,
        toNodeId: evacuationStairId,
        floorId,
        distance: 12,
        weight: 12,
        isActive: true,
        isBidirectional: true,
      },
      select: { id: true },
    });
    routeEdgeIds.push(stairEdge.id);

    const upperFloor = await prisma.floor.create({
      data: {
        number: 99000 + Math.floor(Math.random() * 900),
        name: `Migration E2E Upper Floor ${runId}`,
        isActive: true,
      },
      select: { id: true },
    });
    upperFloorId = upperFloor.id;
    floorIds.push(upperFloorId);

    const createStairsPair = async (
      codeSuffix: string,
      direction: RouteDirection,
    ): Promise<[string, string]> => {
      const code = `${prefix}-${codeSuffix}`;
      const lower = await prisma.routeNode.create({
        data: {
          type: RouteNodeType.STAIRS,
          name: `${code}-lower`,
          floorId,
          x: 100,
          y: 100,
          code,
          direction,
          isActive: true,
        },
        select: { id: true },
      });
      const upper = await prisma.routeNode.create({
        data: {
          type: RouteNodeType.STAIRS,
          name: `${code}-upper`,
          floorId: upperFloorId,
          x: 100,
          y: 100,
          code,
          direction,
          isActive: true,
        },
        select: { id: true },
      });
      routeNodeIds.push(lower.id, upper.id);
      return [lower.id, upper.id];
    };

    [stairsUpLowerId, stairsUpUpperId] = await createStairsPair('stairs-up', RouteDirection.UP);
    [stairsDownLowerId, stairsDownUpperId] = await createStairsPair(
      'stairs-down',
      RouteDirection.DOWN,
    );
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.sharedRoute.deleteMany({ where: { token: { in: sharedTokens } } });
        if (bannerIds.length > 0) {
          await prisma.headerBanner.deleteMany({ where: { id: { in: bannerIds } } });
        }
        if (routeEdgeIds.length > 0) {
          await prisma.routeEdge.deleteMany({ where: { id: { in: routeEdgeIds } } });
        }
        if (infrastructureIconIds.length > 0) {
          await prisma.floorIcon.deleteMany({ where: { id: { in: infrastructureIconIds } } });
        }
        if (routeNodeIds.length > 0) {
          await prisma.routeNode.deleteMany({ where: { id: { in: routeNodeIds } } });
        }
        if (mapObjectIds.length > 0) {
          await prisma.mapObject.deleteMany({ where: { id: { in: mapObjectIds } } });
        }
        if (storeIds.length > 0) {
          await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
        }
        if (assetIds.length > 0) {
          await prisma.fileAsset.deleteMany({ where: { id: { in: assetIds } } });
        }
        if (floorIds.length > 0) {
          await prisma.floor.deleteMany({ where: { id: { in: floorIds } } });
        }
        if (tenantIds.length > 0) {
          await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
        }
      }
    } finally {
      if (app) {
        await teardownE2EApp(app, prisma, {
          userId: session?.userId,
          roleId: session?.roleId,
          createdRole,
        });
      }
    }
  });

  it('revalidates both public scene URLs and changes their ETags after an admin edit', async () => {
    const paths = [
      `/api/public/floors/${floorId}/scene`,
      `/api/public/map/scene?floorId=${floorId}`,
    ];
    const server = app.getHttpServer();
    const before = await Promise.all(paths.map(path => request(server).get(path).expect(200)));
    for (const [index, path] of paths.entries()) {
      const etag: string = before[index].headers.etag;
      expect(etag).toMatch(/^W\//);
      await request(server).get(path).set('If-None-Match', etag).expect(304).expect('');
    }

    const objectId = mapObjectIds[0];
    const name = `Updated scene object ${runId}`;
    await request(server)
      .patch(`/api/admin/map-objects/${objectId}`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ name })
      .expect(200);

    for (const [index, path] of paths.entries()) {
      const changed = await request(server)
        .get(path)
        .set('If-None-Match', before[index].headers.etag)
        .expect(200);
      expect(changed.headers.etag).not.toBe(before[index].headers.etag);
      expect(changed.body.objects).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: objectId, name })]),
      );
      expect(changed.body.meta.generatedAt).toEqual(expect.any(String));
      await request(server).get(path).set('If-None-Match', changed.headers.etag).expect(304);
    }
  });

  describe('Prisma client paths', () => {
    it('connects through the driver adapter and executes raw SQL', async () => {
      const rows = await prisma.$queryRaw<Array<{ value: number }>>`SELECT 1 AS value`;
      expect(rows[0].value).toBe(1);
    });

    it('round-trips Json columns and writes DbNull as SQL NULL', async () => {
      const created = await prisma.store.create({
        data: {
          tenantId: tenantIds[0],
          name: `Migration E2E Json ${runId}`,
          slug: `${prefix}-json-store`,
          workingHours: { tue: { start: '09:00', end: '21:00' } },
        },
        select: { id: true },
      });
      storeIds.push(created.id);

      const read = await prisma.store.findUniqueOrThrow({
        where: { id: created.id },
        select: { workingHours: true },
      });

      expect(read.workingHours).toEqual({ tue: { start: '09:00', end: '21:00' } });

      const nulled = await prisma.store.create({
        data: {
          tenantId: tenantIds[0],
          name: `Migration E2E Json Null ${runId}`,
          slug: `${prefix}-json-null-store`,
          workingHours: Prisma.DbNull,
        },
        select: { id: true },
      });
      storeIds.push(nulled.id);

      const readNull = await prisma.store.findUniqueOrThrow({
        where: { id: nulled.id },
        select: { workingHours: true },
      });

      expect(readNull.workingHours).toBeNull();
    });

    it('resolves the panorama relation added after the previous client generation', async () => {
      const read = await prisma.store.findUniqueOrThrow({
        where: { id: storeId },
        include: { panoramaAsset: true },
      });

      expect(read.panoramaAsset).not.toBeNull();
      expect(read.panoramaAsset?.id).toBe(panoramaAssetId);
      expect(read.panoramaAsset?.kind).toBe(FileAssetKind.IMAGE);
    });

    it('computes relation counts for storePanoramas', async () => {
      const counted = await prisma.fileAsset.findUniqueOrThrow({
        where: { id: panoramaAssetId },
        select: { _count: { select: { storePanoramas: true } } },
      });

      expect(counted._count.storePanoramas).toBe(1);
    });

    it('filters by enum values from the generated client', async () => {
      const anchors = await prisma.routeNode.findMany({
        where: { floorId, type: RouteNodeType.STORE_ANCHOR },
        select: { id: true },
      });

      expect(anchors.map((node) => node.id)).toContain(anchorNodeId);
    });

    it('rolls back an interactive transaction when the callback throws', async () => {
      const slug = `${prefix}-transaction-store`;

      await expect(
        prisma.$transaction(async (tx) => {
          await tx.store.create({
            data: { tenantId: tenantIds[0], name: `Migration E2E Tx ${runId}`, slug },
          });
          throw new Error('forced rollback');
        }),
      ).rejects.toThrow('forced rollback');

      const count = await prisma.store.count({ where: { slug } });
      expect(count).toBe(0);
    });

    it('applies orderBy and take deterministically', async () => {
      const page = await prisma.store.findMany({
        where: { slug: { startsWith: `${prefix}-` } },
        orderBy: { createdAt: 'asc' },
        take: 2,
        select: { id: true },
      });

      expect(page).toHaveLength(2);
    });
  });

  describe('Public store flows', () => {
    it('finds a store by name through the search endpoint', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ query: `Migration E2E Store ${runId}`, limit: 50 })
        .expect(200);

      expect(response.body.map((item: { id: string }) => item.id)).toContain(storeId);
    });

    it('matches searchKeywords in addition to the name', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ query: 'migration keyword marker', limit: 50 })
        .expect(200);

      expect(response.body.map((item: { id: string }) => item.id)).toContain(storeId);
    });

    it('excludes invisible stores from search results', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ query: `Migration E2E Hidden Store ${runId}`, limit: 50 })
        .expect(200);

      expect(response.body.map((item: { id: string }) => item.id)).not.toContain(hiddenStoreId);
    });

    it('returns a store by id with the panorama asset included', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/public/stores/${storeId}`)
        .expect(200);

      expect(response.body.id).toBe(storeId);
      expect(response.body.panoramaAsset).toEqual(
        expect.objectContaining({ id: panoramaAssetId, kind: FileAssetKind.IMAGE }),
      );
      expect(response.body.workingHours).toEqual({ mon: { start: '10:00', end: '22:00' } });
    });
  });

  describe('Route building flows', () => {
    it('builds a route between two nodes with instructions and meta', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId, toNodeId: anchorNodeId })
        .expect(200);

      expect(response.body.totalDistance).toBe(10);
      expect(response.body.routePath).toHaveLength(2);
      expect(response.body.instructions).toHaveLength(2);
      expect(response.body.meta.schemaVersion).toBe('green-mall-route-v2');
      expect(response.body.meta.mode).toBe('normal');
    });

    it('returns 404 when the only connecting edge is blocked', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId, toNodeId: blockedNodeId })
        .expect(404);
    });

    it('builds a route to a store resolved by slug', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/routes/to-store')
        .query({ fromNodeId, storeSlug: `${prefix}-store` })
        .expect(200);

      expect(response.body.targetStore.id).toBe(storeId);
      expect(response.body.toNode.id).toBe(anchorNodeId);
      expect(response.body.totalDistance).toBe(10);
      expect(response.body.evacuation.stair.id).toBe(evacuationStairId);
      expect(response.body.evacuation.route.totalDistance).toBe(22);
    });

    it('builds an evacuation route from the current node to the nearest fire stair', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/routes/evacuation')
        .query({ fromNodeId: anchorNodeId })
        .expect(200);

      expect(response.body.stair.id).toBe(evacuationStairId);
      expect(response.body.route.totalDistance).toBe(22);
      expect(response.body.route.routePath.map((point: { nodeId: string }) => point.nodeId)).toEqual([
        anchorNodeId,
        fromNodeId,
        evacuationStairId,
      ]);
    });

    it('enforces STAIRS direction for vertical routing', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId: stairsUpUpperId, toNodeId: stairsUpLowerId })
        .expect(404);

      const up = await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId: stairsUpLowerId, toNodeId: stairsUpUpperId })
        .expect(200);
      expect(up.body.routePath.map((p: { nodeId: string }) => p.nodeId)).toEqual([
        stairsUpLowerId,
        stairsUpUpperId,
      ]);

      await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId: stairsDownLowerId, toNodeId: stairsDownUpperId })
        .expect(404);

      const down = await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId: stairsDownUpperId, toNodeId: stairsDownLowerId })
        .expect(200);
      expect(down.body.routePath.map((p: { nodeId: string }) => p.nodeId)).toEqual([
        stairsDownUpperId,
        stairsDownLowerId,
      ]);
    });

    it('returns 404 when the evacuation route has no starting node', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/evacuation')
        .query({ fromNodeId: `${prefix}-missing-node` })
        .expect(404);
    });

    it('rejects a to-store request without any store identifier', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/to-store')
        .query({ fromNodeId })
        .expect(400);
    });

    it('returns 404 for an unknown store slug', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/to-store')
        .query({ fromNodeId, storeSlug: `${prefix}-missing` })
        .expect(404);
    });
  });

  describe('Shared routes', () => {
    it('creates a token and returns the payload back', async () => {
      const payload = { from: fromNodeId, to: anchorNodeId, marker: prefix };
      const created = await request(app.getHttpServer())
        .post('/api/public/shared-routes')
        .send({ payload, ttlMinutes: 15 })
        .expect(201);

      expect(typeof created.body.token).toBe('string');
      expect(created.body.token.length).toBeGreaterThan(0);
      expect(new Date(created.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
      sharedTokens.push(created.body.token);

      const fetched = await request(app.getHttpServer())
        .get(`/api/public/shared-routes/${created.body.token}`)
        .expect(200);

      expect(fetched.body).toEqual(payload);
    });

    it('returns 404 for an unknown token', async () => {
      await request(app.getHttpServer())
        .get(`/api/public/shared-routes/${prefix}-unknown`)
        .expect(404);
    });
  });

  describe('Stairs and escalator direction settings', () => {
    it('stores direction on route nodes and infrastructure icons', async () => {
      const createdNode = await request(app.getHttpServer())
        .post('/api/admin/route-nodes')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({
          floorId,
          type: 'ESCALATOR',
          name: `Migration E2E Escalator ${runId}`,
          x: 120,
          y: 120,
          direction: 'DOWN',
        })
        .expect(201);
      routeNodeIds.push(createdNode.body.id);
      expect(createdNode.body.direction).toBe('DOWN');

      const patchedNode = await request(app.getHttpServer())
        .patch(`/api/admin/route-nodes/${createdNode.body.id}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ direction: 'UP' })
        .expect(200);
      expect(patchedNode.body.direction).toBe('UP');

      const createdIcon = await request(app.getHttpServer())
        .post(`/api/admin/floors/${floorId}/infrastructure-icons`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({
          type: 'ESCALATOR',
          name: `Migration E2E Escalator icon ${runId}`,
          direction: 'UP',
          x: 150,
          y: 150,
        })
        .expect(201);
      infrastructureIconIds.push(createdIcon.body.id);
      expect(createdIcon.body.direction).toBe('UP');

      const patchedIcon = await request(app.getHttpServer())
        .patch(`/api/admin/floors/${floorId}/infrastructure-icons/${createdIcon.body.id}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({
          type: 'STAIRS',
          name: `Migration E2E Stairs icon ${runId}`,
          direction: 'BOTH',
          x: 160,
          y: 160,
        })
        .expect(200);
      expect(patchedIcon.body.direction).toBe('BOTH');
      expect(patchedIcon.body.type).toBe('STAIRS');
    });
  });

  describe('Header banners and auth', () => {
    it('serves a newly created banner through the public active endpoint', async () => {
      const previouslyActive = await prisma.headerBanner.findMany({
        where: { isActive: true, deletedAt: null },
        select: { id: true },
      });
      const previouslyActiveIds = previouslyActive.map((banner) => banner.id);

      await prisma.headerBanner.updateMany({
        where: { id: { in: previouslyActiveIds } },
        data: { isActive: false },
      });

      try {
        const created = await request(app.getHttpServer())
          .post('/api/admin/header-banners')
          .set('Authorization', `Bearer ${session.accessToken}`)
          .send({
            title: `Migration E2E Banner ${runId}`,
            subtitle: 'regression',
            assetId: panoramaAssetId,
            isActive: true,
            sortOrder: 0,
          })
          .expect(201);

        bannerIds.push(created.body.id);

        const active = await request(app.getHttpServer())
          .get('/api/public/header-banners/active')
          .expect(200);

        expect(active.body.id).toBe(created.body.id);
        expect(active.body.title).toBe(`Migration E2E Banner ${runId}`);
        expect(active.body.isActive).toBe(true);
      } finally {
        await prisma.headerBanner.updateMany({
          where: { id: { in: previouslyActiveIds } },
          data: { isActive: true },
        });
      }
    });

    it('logs in, reads the current user, refreshes and logs out', async () => {
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: `e2e-admin-${runId}@greenmall.local`, password: ADMIN_PASSWORD })
        .expect(201);

      const me = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);

      expect(me.body.id).toBe(session.userId);

      const refreshed = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .send({ refreshToken: login.body.refreshToken })
        .expect(201);

      expect(typeof refreshed.body.accessToken).toBe('string');

      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
        .send({ refreshToken: refreshed.body.refreshToken })
        .expect(201);
    });
  });
});