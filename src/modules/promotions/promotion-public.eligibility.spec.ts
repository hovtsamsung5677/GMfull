import {
  buildPublicPromotionWhere,
  hasConsistentPublicPromotionTenant,
} from './promotion-public.eligibility';

describe('promotion-public.eligibility', () => {
  const now = new Date('2026-06-01T12:00:00.000Z');

  describe('buildPublicPromotionWhere', () => {
    it('requires an active, non-deleted promotion bound to a store and tenant', () => {
      const where = buildPublicPromotionWhere(now, 's1');

      expect(where).toEqual(
        expect.objectContaining({
          isActive: true,
          deletedAt: null,
          storeId: 's1',
          tenantId: { not: null },
          store: { is: { isActive: true, isVisible: true } },
          tenant: { is: { isActive: true } },
        }),
      );
    });

    it('matches any store when no storeId is supplied', () => {
      const where = buildPublicPromotionWhere(now);

      expect(where.storeId).toEqual({ not: null });
    });

    it('allows promotions that have not started yet or already started', () => {
      const where = buildPublicPromotionWhere(now);

      expect(where.AND).toEqual([
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      ]);
    });

    it('treats endsAt as exclusive at the current moment', () => {
      const where = buildPublicPromotionWhere(now);
      const and = where.AND as Array<Record<string, unknown>>;

      expect(and[1]).toEqual({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] });
    });
  });

  describe('hasConsistentPublicPromotionTenant', () => {
    it('accepts a promotion whose store belongs to the same tenant', () => {
      expect(
        hasConsistentPublicPromotionTenant({
          tenantId: 't1',
          store: { tenantId: 't1' },
        }),
      ).toBe(true);
    });

    it('rejects a promotion without a tenant', () => {
      expect(
        hasConsistentPublicPromotionTenant({
          tenantId: null,
          store: { tenantId: null },
        }),
      ).toBe(false);
    });

    it('rejects a promotion whose store tenant differs', () => {
      expect(
        hasConsistentPublicPromotionTenant({
          tenantId: 't1',
          store: { tenantId: 't2' },
        }),
      ).toBe(false);
    });

    it('rejects a promotion without a store', () => {
      expect(
        hasConsistentPublicPromotionTenant({
          tenantId: 't1',
          store: null,
        }),
      ).toBe(false);
    });

    it('rejects when the store has no tenant', () => {
      expect(
        hasConsistentPublicPromotionTenant({
          tenantId: 't1',
          store: { tenantId: null },
        }),
      ).toBe(false);
    });
  });
});