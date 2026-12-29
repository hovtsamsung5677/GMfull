import { AnalyticsEventType, Prisma } from '../../generated/prisma/client';

export async function lockCampaignForImpression(tx: Prisma.TransactionClient, campaignId: string) {
  // Both delivery and confirmation use this row as the campaign-wide lock.
  const [campaign] = await tx.$queryRaw<
    {
      impressionLimit: number | null;
      isActive: boolean;
      deletedAt: Date | null;
    }[]
  >`
    SELECT "impressionLimit", "isActive", "deletedAt"
    FROM "AdCampaign" WHERE id = ${campaignId} FOR UPDATE
  `;
  return campaign;
}

export async function impressionClock(tx: Prisma.TransactionClient): Promise<Date> {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return row.now;
}

export function countConfirmedImpressions(tx: Prisma.TransactionClient, campaignId: string) {
  return tx.analyticsEvent.count({
    where: { campaignId, type: AnalyticsEventType.AD_IMPRESSION },
  });
}
