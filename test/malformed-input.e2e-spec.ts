import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service';
import {
  AdminSession,
  createE2EApp,
  loginAsSuperAdmin,
  teardownE2EApp,
} from './e2e-helpers';

describe('Malformed input handling (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let session: AdminSession;
  let createdRole: boolean;

  const runId = `${Date.now()}-${process.pid}`;
  const prefix = `badinput-e2e-${runId}`;

  beforeAll(async () => {
    const created = await createE2EApp();
    app = created.app;
    prisma = created.prisma;

    const auth = await loginAsSuperAdmin(app, prisma, runId);
    session = auth.session;
    createdRole = auth.createdRole;
  });

  afterAll(async () => {
    if (app) {
      await teardownE2EApp(app, prisma, {
        userId: session?.userId,
        roleId: session?.roleId,
        createdRole,
      });
    }
  });

  describe('auth', () => {
    it('rejects an empty login payload', async () => {
      await request(app.getHttpServer()).post('/api/auth/login').send({}).expect(400);
    });

    it('rejects a non-email login', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin', password: 'Admin12345!' })
        .expect(400);
    });

    it('rejects a short password', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin@greenmall.local', password: '123' })
        .expect(400);
    });

    it('rejects unknown login fields', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin@greenmall.local', password: 'Admin12345!', remember: true })
        .expect(400);
    });

    it('rejects a too-short refresh token with 400', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .send({ refreshToken: 'not-a-token' })
        .expect(400);
    });

    it('rejects a well-formed but unknown refresh token with 401', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .send({ refreshToken: 'garbage-token-000000' })
        .expect(401);
    });
  });

  describe('public store search', () => {
    it('rejects limit=0', async () => {
      await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ limit: 0 })
        .expect(400);
    });

    it('rejects limit above the maximum', async () => {
      await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ limit: 51 })
        .expect(400);
    });

    it('rejects a negative page', async () => {
      await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ page: -1 })
        .expect(400);
    });

    it('accepts an empty query and returns a list', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ query: '' })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
    });

    it('does not break on an injection-like query', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/public/stores/search')
        .query({ query: `' OR 1=1 --`, limit: 50 })
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.some((item: { name: string }) => item.name.includes('OR 1=1'))).toBe(
        false,
      );
    });

    it('returns 404 for a non-existent store id', async () => {
      await request(app.getHttpServer()).get('/api/public/stores/does-not-exist').expect(404);
    });
  });

  describe('route building', () => {
    it('rejects a build request without parameters', async () => {
      await request(app.getHttpServer()).get('/api/public/routes/build').expect(400);
    });

    it('rejects an empty fromNodeId with 400', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/build')
        .query({ fromNodeId: '', toNodeId: 'n2' })
        .expect(400);
    });

    it('rejects to-store without any store identifier', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/to-store')
        .query({ fromNodeId: 'n1' })
        .expect(400);
    });

    it('returns 404 for an unknown store slug', async () => {
      await request(app.getHttpServer())
        .get('/api/public/routes/to-store')
        .query({ fromNodeId: 'n1', storeSlug: `${prefix}-missing` })
        .expect(404);
    });
  });

  describe('shared routes', () => {
    it('rejects a request without a payload', async () => {
      await request(app.getHttpServer()).post('/api/public/shared-routes').send({}).expect(400);
    });

    it('rejects ttlMinutes=0', async () => {
      await request(app.getHttpServer())
        .post('/api/public/shared-routes')
        .send({ payload: { a: 1 }, ttlMinutes: 0 })
        .expect(400);
    });

    it('rejects ttlMinutes above one week', async () => {
      await request(app.getHttpServer())
        .post('/api/public/shared-routes')
        .send({ payload: { a: 1 }, ttlMinutes: 60 * 24 * 7 + 1 })
        .expect(400);
    });

    it('returns 404 for an unknown token', async () => {
      await request(app.getHttpServer())
        .get(`/api/public/shared-routes/${prefix}-unknown`)
        .expect(404);
    });
  });

  describe('admin endpoints', () => {
    it('requires authentication', async () => {
      await request(app.getHttpServer()).post('/api/admin/categories').send({}).expect(401);
    });

    it('rejects an empty category payload', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/categories')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({})
        .expect(400);
    });

    it('rejects unknown category fields', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/categories')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ name: 'Fashion', slugSuffix: 'x' })
        .expect(400);
    });

    it('rejects an over-long store name', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/stores')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ name: 'a'.repeat(161) })
        .expect(400);
    });

    it('rejects a negative banner sortOrder', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/header-banners')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ title: 'Banner', sortOrder: -1 })
        .expect(400);
    });

    it('rejects HTML tags in store, banner and promotion text fields', async () => {
      const auth = `Bearer ${session.accessToken}`;

      const store = await request(app.getHttpServer())
        .post('/api/admin/stores')
        .set('Authorization', auth)
        .send({ name: `${prefix}-<script>alert(1)</script>` })
        .expect(400);
      expect(JSON.stringify(store.body)).toContain('HTML');

      const banner = await request(app.getHttpServer())
        .post('/api/admin/header-banners')
        .set('Authorization', auth)
        .send({ title: '<img src=x onerror=alert(1)>', isActive: false })
        .expect(400);
      expect(JSON.stringify(banner.body)).toContain('HTML');

      const promotion = await request(app.getHttpServer())
        .post('/api/admin/promotions')
        .set('Authorization', auth)
        .send({
          title: '<b>Promo</b>',
          slug: `${prefix}-html-promotion`,
          isActive: false,
        })
        .expect(400);
      expect(JSON.stringify(promotion.body)).toContain('HTML');
    });

    it('rejects an array system setting value', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/system-settings')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ key: `${prefix}.setting`, value: [1, 2, 3] })
        .expect(400);
    });

    it('rejects a malformed floor number', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/floors')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ number: 0, name: 'Ground' })
        .expect(400);
    });
  });
});