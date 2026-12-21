import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service';
import { AdminSession, createE2EApp, loginAsSuperAdmin, teardownE2EApp } from './e2e-helpers';

describe('Security hardening (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let session: AdminSession;
  let createdRole: boolean;

  const runId = `${Date.now()}-${process.pid}`;
  const prefix = `security-e2e-${runId}`;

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

  it('rejects javascript: and protocol-relative banner links', async () => {
    const auth = `Bearer ${session.accessToken}`;

    for (const linkUrl of ['javascript:alert(1)', 'data:text/html,<b>x</b>', '//evil.example']) {
      await request(app.getHttpServer())
        .post('/api/admin/header-banners')
        .set('Authorization', auth)
        .send({ title: `${prefix}-link`, linkUrl, isActive: false })
        .expect(400);
    }
  });

  it('rate limits repeated failed logins with 429', async () => {
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 12; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: `${prefix}@greenmall.local`, password: 'WrongPassword123!' });
      statuses.push(response.status);
    }

    expect(statuses).toContain(429);
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});
