import { Injectable, NotFoundException } from '@nestjs/common';
import { AdTargetType, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { normalizeAdSlotCode } from '../ad-slots/ad-slot-code';
import { buildPublicPromotionWhere } from '../promotions/promotion-public.eligibility';
import {
  countConfirmedImpressions,
  impressionClock,
  lockCampaignForImpression,
} from './impression-limit';
import { PublicAdDeliveryResponseDto } from './dto/public-ad-response.dto';
import {
  hasAvailablePublicAdTarget,
  publicAdCandidateSelect,
  publicAdCreativeWhere,
  toPublicAdDeliveryResponse,
} from './public-ad.projection';

const RESERVATION_TTL_MS = 60_000;

@Injectable()
export class PublicAdsService {
  constructor(private readonly prisma: PrismaService) {}

  async deliverBySlotCode(slotCode: string): Promise<PublicAdDeliveryResponseDto> {
    const slot = await this.prisma.adSlot.findFirst({
      where: {
        code: normalizeAdSlotCode(slotCode),
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        code: true,
        placement: true,
      },
    });

    if (!slot) {
      throw new NotFoundException('Ad slot not found');
    }

    const now = new Date();
    const candidates = await this.prisma.adCampaignAssignment.findMany({
      where: {
        slotId: slot.id,
        isActive: true,
        deletedAt: null,
        campaign: {
          is: {
            isActive: true,
            deletedAt: null,
            placement: slot.placement,
            creatives: {
              some: publicAdCreativeWhere,
            },
            AND: [
              {
                OR: [{ startsAt: null }, { startsAt: { lte: now } }],
              },
              {
                OR: [{ endsAt: null }, { endsAt: { gt: now } }],
              },
              {
                OR: [
                  { targetType: AdTargetType.NONE },
                  { targetType: AdTargetType.URL },
                  {
                    targetType: AdTargetType.STORE,
                    targetStore: {
                      is: {
                        isActive: true,
                        isVisible: true,
                        tenant: {
                          is: {
                            isActive: true,
                          },
                        },
                      },
                    },
                  },
                  {
                    targetType: AdTargetType.PROMOTION,
                    targetPromotion: {
                      is: buildPublicPromotionWhere(now),
                    },
                  },
                ],
              },
            ],
          },
        },
      },
      orderBy: [
        { campaign: { priority: 'desc' } },
        { campaign: { createdAt: 'desc' } },
        { campaign: { id: 'asc' } },
      ],
      select: publicAdCandidateSelect,
    });

    const publicSlot = { code: slot.code, placement: slot.placement };
    for (const candidate of candidates) {
      if (!hasAvailablePublicAdTarget(candidate)) continue;
      const response = toPublicAdDeliveryResponse(publicSlot, candidate);
      if (!response.ad) continue;

      const ad = response.ad;
      const reservedAd = await this.prisma.$transaction(
        async tx => {
          const campaign = await lockCampaignForImpression(tx, ad.campaignId);
          if (!campaign?.isActive || campaign.deletedAt) return null;
          if (campaign.impressionLimit === null) return ad;

          const now = await impressionClock(tx);
          const campaignId = ad.campaignId;
          await tx.adImpressionReservation.deleteMany({
            where: { campaignId, expiresAt: { lte: now } },
          });
          const confirmed = await countConfirmedImpressions(tx, campaignId);
          const reserved = await tx.adImpressionReservation.count({ where: { campaignId } });
          if (confirmed + reserved >= campaign.impressionLimit) return null;

          const reservation = await tx.adImpressionReservation.create({
            data: {
              campaignId,
              slotId: slot.id,
              creativeId: ad.creative.id,
              expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS),
            },
            select: { id: true, expiresAt: true },
          });
          return { ...ad, impressionReservation: reservation };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

      if (reservedAd) return { slot: publicSlot, ad: reservedAd };
    }

    return { slot: publicSlot, ad: null };
  }
}
