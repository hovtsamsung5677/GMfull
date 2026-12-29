import { AnalyticsService } from '../analytics/analytics.service';
import { RoutesService } from './routes.service';
import type { PrismaService } from '../../database/prisma.service';

function buildFixture(options: { escalator?: boolean; elevator?: boolean } = {}) {
  const includeEscalator = options.escalator ?? true;
  const includeElevator = options.elevator ?? true;
  const node = (
    id: string,
    floor: number,
    type: string,
    x = 0,
    y = 0,
  ) => ({
    id,
    floor: { number: floor },
    floorId: String(floor),
    type,
    code: null as string | null,
    x,
    y,
    z: 0,
    isActive: true,
    metadata: {},
  });
  const nodes = [
    node('start', 1, 'PANEL'),
    node('end', 2, 'STORE_ANCHOR'),
    ...(includeEscalator
      ? [node('esc1', 1, 'ESCALATOR', 10, 0), node('esc2', 2, 'ESCALATOR', 20, 0)]
      : []),
    ...(includeElevator
      ? [node('lift1', 1, 'ELEVATOR', 10, 0), node('lift2', 2, 'ELEVATOR', 20, 0)]
      : []),
    node('stair1', 1, 'STAIRS', 10, 0),
    node('stair2', 2, 'STAIRS', 20, 0),
  ];
  const verticalNodes = nodes.filter(n => ['ESCALATOR', 'ELEVATOR', 'STAIRS'].includes(n.type));
  const edge = (from: string, to: string, distance = 10) => {
    const fromNode = nodes.find(n => n.id === from)!;
    const toNode = nodes.find(n => n.id === to)!;
    return {
      id: `${from}-${to}`,
      fromNodeId: from,
      toNodeId: to,
      fromNode,
      toNode,
      isBidirectional: true,
      distance,
      weight: distance,
    };
  };
  // Give vertical nodes codes so buildVerticalEdges links adjacent floors per type.
  for (const group of ['ESCALATOR', 'ELEVATOR', 'STAIRS'] as const) {
    const matching = verticalNodes.filter(n => n.type === group);
    const code = group.toLowerCase();
    matching.forEach(n => (n.code = code));
  }
  const edges = [
    ...verticalNodes
      .filter(n => n.floorId === '1')
      .map(n => edge('start', n.id)),
    ...verticalNodes
      .filter(n => n.floorId === '2')
      .map(n => edge(n.id, 'end')),
  ];
  const db = {
    routeNode: {
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(nodes.find(n => n.id === where.id) ?? null),
      findMany: () => Promise.resolve(nodes),
    },
    routeEdge: { findMany: () => Promise.resolve(edges) },
    systemSetting: { findUnique: () => Promise.resolve(null) },
    analyticsEvent: {
      findMany: () => Promise.resolve([]),
      create: jest.fn(),
    },
    $transaction: (rows: unknown[]) => Promise.all(rows),
  } as unknown as PrismaService;
  const service = new RoutesService(db, new AnalyticsService(db));
  return () => service.build({ fromNodeId: 'start', toNodeId: 'end' });
}

describe('vertical transport priority', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('prefers escalator when escalator, elevator and stairs are available', async () => {
    const route = await buildFixture()();
    expect(route.nodes.map(n => n.id)).toEqual(['start', 'esc1', 'esc2', 'end']);
  });

  it('prefers elevator over stairs when no escalator is available', async () => {
    const route = await buildFixture({ escalator: false })();
    expect(route.nodes.map(n => n.id)).toEqual(['start', 'lift1', 'lift2', 'end']);
  });

  it('uses stairs when neither escalator nor elevator is available', async () => {
    const route = await buildFixture({ escalator: false, elevator: false })();
    expect(route.nodes.map(n => n.id)).toEqual(['start', 'stair1', 'stair2', 'end']);
  });
});
