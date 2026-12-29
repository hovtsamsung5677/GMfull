import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service';
import { createE2EApp } from './e2e-helpers';

describe('Strict advertising impression limit (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assetId: string;
  let campaignId: string;
  let creativeId: string;
  const slotIds: string[] = [];
  const runId = `e2e-cap-${process.pid}-${Date.now()}`;
  const slotCodes = [`${runId}-a`, `${runId}-b`];
  const placement = 'MOBILE_HOME_BANNER';

  beforeAll(async () => {
    ({ app, prisma } = await createE2EApp());
    await app.listen(0, '127.0.0.1');
    assetId = (
      await prisma.fileAsset.create({
        data: { filename: runId, url: `/uploads/${runId}`, kind: 'IMAGE' },
      })
    ).id;
    campaignId = (
      await prisma.adCampaign.create({
        data: { name: runId, placement, impressionLimit: 2 },
      })
    ).id;
    creativeId = (await prisma.adCreative.create({ data: { campaignId, assetId } })).id;
    for (const code of slotCodes) {
      const slot = await prisma.adSlot.create({ data: { code, name: code, placement } });
      slotIds.push(slot.id);
      await prisma.adCampaignAssignment.create({ data: { campaignId, slotId: slot.id } });
    }
    await prisma.analyticsEvent.create({
      data: {
        type: 'AD_IMPRESSION',
        source: 'MOBILE',
        campaignId,
        creativeId,
        adSlotId: slotIds[0],
      },
    });
  });

  afterAll(async () => {
    if (!app) return;
    try {
      if (campaignId) await prisma.analyticsEvent.deleteMany({ where: { campaignId } });
      if (campaignId) await prisma.adCampaign.deleteMany({ where: { id: campaignId } });
      await prisma.adSlot.deleteMany({ where: { id: { in: slotIds } } });
      if (assetId) await prisma.fileAsset.deleteMany({ where: { id: assetId } });
    } finally {
      await app.close();
    }
  });

  it('reserves the last impression once across slots, releases expiration and confirms only once', async () => {
    const deliver = (code: string) =>
      request(app.getHttpServer())
        .get(`/api/public/ads/slots/${code}`)
        .expect(200)
        .expect('Cache-Control', 'no-store');
    const track = (slotCode: string, key: string, impressionReservationId?: string) =>
      request(app.getHttpServer())
        .post('/api/public/ads/events')
        .send({
          slotCode,
          clientEventId: `${runId}-${key}`,
          type: 'AD_IMPRESSION',
          source: 'MOBILE',
          campaignId,
          creativeId,
          impressionReservationId,
        });

    const responses = await Promise.all(
      Array.from({ length: 16 }, (_, index) => deliver(slotCodes[index % slotCodes.length])),
    );
    const winners = responses.filter(response => response.body.ad?.campaignId === campaignId);
    expect(winners).toHaveLength(1);
    expect(responses.filter(response => response.body.ad === null)).toHaveLength(15);
    const { slot, ad } = winners[0].body;
    const expiredId = ad.impressionReservation.id;
    await track(slot.code, 'missing-reservation').expect(409);
    const otherSlot = slotCodes.find(code => code !== slot.code)!;
    await track(otherSlot, 'wrong-slot', expiredId).expect(409);

    await prisma.adImpressionReservation.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(0) },
    });
    await track(slot.code, 'expired-reservation', expiredId).expect(409);
    const next = await deliver(otherSlot);
    const reservationId = next.body.ad.impressionReservation.id;
    expect(reservationId).not.toBe(expiredId);

    const confirmations = await Promise.all([
      track(otherSlot, 'valid', reservationId),
      track(otherSlot, 'valid', reservationId),
    ]);
    expect(confirmations.map(response => response.status).sort()).toEqual([200, 201]);
    await track(otherSlot, 'duplicate-reservation', reservationId).expect(409);
    expect((await deliver(slotCodes[0])).body.ad).toBeNull();
    expect((await deliver(slotCodes[1])).body.ad).toBeNull();
    expect(await prisma.adImpressionReservation.count({ where: { campaignId } })).toBe(0);
    expect(
      await prisma.analyticsEvent.count({
        where: { campaignId, type: 'AD_IMPRESSION' },
      }),
    ).toBe(2);
  });
});
