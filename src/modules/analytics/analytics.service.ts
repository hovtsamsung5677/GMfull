import { Injectable } from '@nestjs/common';
import { AnalyticsEventType, AnalyticsSource, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

type RouteBuiltPayload = {
  fromNodeId?: string;
  toNodeId?: string;
  floorId?: string | null;
  totalDistance?: number;
  totalWeight?: number;
  edgeIds?: string[];
  mode?: 'normal' | 'emergency';
};

type RollupRow = {
  edgeId: string;
  count: number;
};

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async recordRouteBuilt(params: {
    sessionId?: string;
    panelId?: string;
    payload: RouteBuiltPayload;
    source?: AnalyticsSource;
  }): Promise<void> {
    const { payload, ...rest } = params;

    await this.prisma.analyticsEvent.create({
      data: {
        type: AnalyticsEventType.ROUTE_CALCULATED,
        source: rest.source ?? AnalyticsSource.MOBILE,
        sessionId: rest.sessionId,
        panelId: rest.panelId,
        payload: {
          ...payload,
          recordedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });
  }

  // Each server-built route has a timestamp and the actual traversed edges.
  // Deduplicate within a trip (e.g. several stops of the same elevator).
  async countRecentUsage(keysByEdge: Map<string, string>): Promise<Map<string, number>> {
    const now = new Date();
    const events = await this.prisma.analyticsEvent.findMany({
      where: {
        type: AnalyticsEventType.ROUTE_CALCULATED,
        createdAt: { gt: new Date(now.getTime() - ROUTE_USAGE_WINDOW_MS), lte: now },
        clientEventId: null,
      },
      select: { payload: true },
    });
    const counts = new Map<string, number>();
    for (const { payload } of events) {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) continue;
      if (payload.mode !== 'normal' || !Array.isArray(payload.edgeIds)) continue;
      const used = new Set<string>();
      for (const id of payload.edgeIds) {
        const key = typeof id === 'string' && keysByEdge.get(id);
        if (key) used.add(key);
      }
      for (const key of used) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  async getEdgeUsage(floorId?: string): Promise<RollupRow[]> {
    const edges = await this.prisma.routeEdge.findMany({
      where: { isActive: true, ...(floorId ? { floorId } : {}) },
      select: { id: true },
    });
    const counts = await this.countRecentUsage(new Map(edges.map(({ id }) => [id, id])));
    return Array.from(counts, ([edgeId, count]) => ({ edgeId, count })).sort(
      (a, b) => b.count - a.count,
    );
  }
}

export const ROUTE_USAGE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes rolling window
