import { AnalyticsService } from '../analytics/analytics.service';
import { RoutesService } from './routes.service';
import type { PrismaService } from '../../database/prisma.service';

function fixture(count: number, extra = 10, enabled = true) {
  const node = (id: string, floor: number, type: string, code: string | null = null) => ({
    id,
    floor: { number: floor },
    floorId: String(floor),
    type,
    code,
    x: 0,
    y: 0,
    z: 0,
    isActive: true,
    metadata: {},
  });
  const nodes = [
    node('start', 1, 'PANEL'),
    node('end', 2, 'STORE_ANCHOR'),
    node('a', 1, 'ELEVATOR', '1'),
    node('b', 2, 'ELEVATOR', '1'),
    node('c', 1, 'STAIRS', '1'),
    node('d', 2, 'STAIRS', '1'),
  ];
  const edge = (from: number, to: number, distance: number) => ({
    id: String(from) + to,
    fromNodeId: nodes[from].id,
    toNodeId: nodes[to].id,
    fromNode: nodes[from],
    toNode: nodes[to],
    isBidirectional: true,
    distance,
    weight: distance,
  });
  const edges = [edge(0, 2, 50), edge(3, 1, 50), edge(0, 4, 50 + extra), edge(5, 1, 50)];
  const payload = { mode: 'normal', edgeIds: ['vertical:b->a', 'vertical:a->b', '02'] };
  const events = Array.from({ length: count }, () => ({ payload }));
  const findMany = jest.fn().mockImplementation(async () => events);
  const db = {
    routeNode: {
      findUnique: ({ where }: { where: { id: string } }) => nodes.find(n => n.id === where.id),
      findMany: () => nodes,
    },
    routeEdge: { findMany: () => edges },
    systemSetting: { findUnique: () => ({ value: { enabled, overloadThreshold: 30 } }) },
    analyticsEvent: { findMany, create: jest.fn() },
    $transaction: (rows: unknown[]) => Promise.all(rows),
  } as unknown as PrismaService;
  const service = new RoutesService(db, new AnalyticsService(db));
  return {
    nodes,
    events,
    findMany,
    build: () => service.build({ fromNodeId: 'start', toNodeId: 'end' }),
  };
}

describe('adaptive elevator routing', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());
  it('counts one trip per shaft, both directions, only within 15 minutes', async () => {
    const f = fixture(29);
    f.events.push({ payload: { mode: 'emergency', edgeIds: ['vertical:a->b'] } });
    expect((await f.build()).nodes.map(n => n.id)).toEqual(['start', 'a', 'b', 'end']);
    const { gt, lte } = f.findMany.mock.calls[0][0].where.createdAt;
    expect(lte.getTime() - gt.getTime()).toBe(900000);
  });
  it('uses the stairs at threshold and keeps original horizontal distances', async () => {
    const route = await fixture(30).build();
    expect(route.nodes.map(n => n.id)).toEqual(['start', 'c', 'd', 'end']);
    expect(route.totalDistance).toBe(111);
  });
  it('does not use a long detour, emergency stairs or a busy staircase', async () => {
    const emergency = fixture(30);
    emergency.nodes[4].metadata = { isEvacuation: true };
    const full = fixture(30);
    full.events.forEach(e => (e.payload.edgeIds = ['vertical:a->b', 'vertical:c->d']));
    for (const f of [fixture(30, 21), fixture(30, 10, false), emergency, full]) {
      expect((await f.build()).nodes.map(n => n.id)).toEqual(['start', 'a', 'b', 'end']);
    }
  });
});
