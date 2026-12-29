import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RouteNodeType } from '../../generated/prisma/client';
import { isEvacuationStairNode } from '../../common/utils/evacuation.util';
import {
  ESCALATOR_SCHEDULE_KEY,
  isEscalatorReversedOn,
  normalizeEscalatorSchedule,
  resolveEscalatorDirection,
  type EscalatorSchedule,
} from '../../common/utils/escalator-schedule.util';
import { isPrimaryStoreRelation } from '../../common/utils/store-primary.util';
import { PrismaService } from '../../database/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { RouteEdgeResponseDto } from '../route-edges/dto/route-edge-response.dto';
import { RouteNodeResponseDto } from '../route-nodes/dto/route-node-response.dto';
import { BuildEvacuationQueryDto } from './dto/build-evacuation-query.dto';
import { BuildRouteToStoreQueryDto } from './dto/build-route-to-store-query.dto';
import {
  BuildRouteToStoreResponseDto,
  RouteToStoreEvacuationDto,
  RouteToStoreTargetStoreDto,
} from './dto/build-route-to-store-response.dto';
import { BuildRouteQueryDto } from './dto/build-route-query.dto';
import {
  BuildRouteResponseDto,
  RouteInstructionDto,
  RouteMetaDto,
  RoutePathPointDto,
  RouteSegmentDto,
} from './dto/build-route-response.dto';

const routeNodeInclude = {
  floor: {
    select: {
      id: true,
      number: true,
      name: true,
    },
  },
} satisfies Prisma.RouteNodeInclude;

const routeEdgeInclude = {
  floor: {
    select: {
      id: true,
      number: true,
      name: true,
    },
  },
  fromNode: {
    include: routeNodeInclude,
  },
  toNode: {
    include: routeNodeInclude,
  },
} satisfies Prisma.RouteEdgeInclude;

type RouteNodeWithFloor = Prisma.RouteNodeGetPayload<{
  include: typeof routeNodeInclude;
}>;

type RouteEdgeWithRelations = Prisma.RouteEdgeGetPayload<{
  include: typeof routeEdgeInclude;
}>;

const routeTargetStoreInclude = {
  category: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  mapObjects: {
    where: {
      isActive: true,
    },
    select: {
      id: true,
      metadata: true,
      routeNodes: {
        where: {
          isActive: true,
        },
        select: {
          id: true,
          type: true,
          metadata: true,
          sortOrder: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      },
    },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  },
} satisfies Prisma.StoreInclude;

type RouteTargetStore = Prisma.StoreGetPayload<{
  include: typeof routeTargetStoreInclude;
}>;

type GraphConnection = {
  toNodeId: string;
  edgeId: string;
  cost: number;
  distance: number;
};

type PreviousStep = {
  nodeId: string;
  edgeId: string;
  cost: number;
  distance: number;
};

type ShortestPath = {
  nodeIds: string[];
  edgeIds: string[];
  totalDistance: number;
  totalWeight: number;
};

const routeRenderingMeta = {
  supports2D: true,
  supports3D: true,
  coordinateSystem: 'mall-local',
  usesXYZ: true,
};

/** Приоритет вертикального транспорта: эскалатор → лифт → лестница. */
const VERTICAL_BASE_COST_BY_TYPE: Record<'ESCALATOR' | 'ELEVATOR' | 'STAIRS', number> = {
  ESCALATOR: 500,
  ELEVATOR: 1500,
  STAIRS: 3000,
};

@Injectable()
export class RoutesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
  ) {}

  async build(query: BuildRouteQueryDto): Promise<BuildRouteResponseDto> {
    const mode = query.emergencyMode ? 'emergency' : 'normal';
    const [fromNode, toNode] = await this.prisma.$transaction([
      this.prisma.routeNode.findUnique({
        where: { id: query.fromNodeId },
        include: routeNodeInclude,
      }),
      this.prisma.routeNode.findUnique({
        where: { id: query.toNodeId },
        include: routeNodeInclude,
      }),
    ]);

    if (!fromNode || !fromNode.isActive) {
      throw new NotFoundException('From route node not found');
    }

    if (mode !== 'emergency' && (!toNode || !toNode.isActive)) {
      throw new NotFoundException('To route node not found');
    }

    if (query.floorId) {
      const floor = await this.prisma.floor.findFirst({
        where: { id: query.floorId, isActive: true },
        select: { id: true },
      });

      if (!floor) {
        throw new NotFoundException('Floor not found');
      }

      if (fromNode.floorId !== query.floorId) {
        throw new NotFoundException('From route node not found on selected floor');
      }

      if (toNode && toNode.floorId !== query.floorId) {
        throw new NotFoundException('To route node not found on selected floor');
      }
    }

    const graphWhere: Prisma.RouteNodeWhereInput = {
      isActive: true,
      ...(query.floorId ? { floorId: query.floorId } : {}),
    };

    const edgeWhere: Prisma.RouteEdgeWhereInput = query.floorId
      ? {
          isActive: true,
          floorId: query.floorId,
          fromNode: { isActive: true, floorId: query.floorId },
          toNode: { isActive: true, floorId: query.floorId },
        }
      : {
          isActive: true,
          fromNode: { isActive: true },
          toNode: { isActive: true },
        };

    const [nodes, edges] = await this.prisma.$transaction([
      this.prisma.routeNode.findMany({
        where: graphWhere,
        include: routeNodeInclude,
      }),
      this.prisma.routeEdge.findMany({
        where: edgeWhere,
        include: routeEdgeInclude,
      }),
    ]);

    // Exclude edges temporarily blocked for maintenance (metadata.blocked=true).
    const activeEdges = edges.filter(edge => !this.isBlockedEdge(edge));

    const nodeById = new Map(nodes.map(node => [node.id, node]));
    const edgeById = new Map(activeEdges.map(edge => [edge.id, edge]));

    console.log('[routes] build graph loaded', {
      fromNodeId: fromNode.id,
      toNodeId: toNode?.id ?? null,
      floorId: query.floorId ?? 'all',
      nodesCount: nodes.length,
      edgesCount: edges.length,
      fromNodeInGraph: nodeById.has(fromNode.id),
      toNodeInGraph: toNode ? nodeById.has(toNode.id) : false,
    });

    if (!nodeById.has(fromNode.id)) {
      throw new NotFoundException('Route not found for selected floor');
    }

    const verticalEdges = this.buildVerticalEdges(nodes, await this.loadEscalatorSchedule());
    const allEdges = activeEdges.concat(verticalEdges);

    console.log('[routes] build vertical edges', {
      count: verticalEdges.length,
      items: verticalEdges.map(e => ({
        id: e.id,
        from: e.fromNodeId,
        to: e.toNodeId,
        distance: e.distance,
      })),
    });

    // Effective target: in emergency mode we route to the nearest active exit node.
    let effectiveToNode: RouteNodeWithFloor;
    let emergencyExitUsed: string | null = null;

    if (mode === 'emergency') {
      const exitNode = this.findNearestExitNode(fromNode, nodes, allEdges);
      if (!exitNode) {
        throw new NotFoundException('No active emergency exit node found for evacuation routing');
      }
      effectiveToNode = exitNode;
      emergencyExitUsed = exitNode.id;
    } else {
      effectiveToNode = toNode!;
    }

    if (!nodeById.has(effectiveToNode.id)) {
      throw new NotFoundException('Route not found for selected floor');
    }

    const baseline = this.findShortestPath({
      nodes,
      edges: allEdges,
      fromNodeId: fromNode.id,
      toNodeId: effectiveToNode.id,
    });
    const { path, routingReport } = baseline && mode === 'normal'
      ? await this.chooseTransfer(baseline, nodes, activeEdges, verticalEdges)
      : { path: baseline, routingReport: {} };

    console.log('[routes] build shortestPath result', {
      fromNodeId: fromNode.id,
      toNodeId: effectiveToNode.id,
      mode,
      pathFound: Boolean(path),
      pathNodeIds: path?.nodeIds,
      pathEdgeIds: path?.edgeIds,
      totalDistance: path?.totalDistance,
    });

    if (!path) {
      console.log('[routes] build graph debug', {
        nodes: nodes.map(n => ({
          id: n.id,
          floorId: n.floorId,
          type: n.type,
          code: n.code,
        })),
        edges: activeEdges.map(e => ({
          id: e.id,
          from: e.fromNodeId,
          to: e.toNodeId,
          floorId: e.floorId,
        })),
        verticalEdges: verticalEdges.map(e => ({
          id: e.id,
          from: e.fromNodeId,
          to: e.toNodeId,
          floorId: e.floorId,
        })),
      });
      throw new NotFoundException(
        `Route not found between ${fromNode.id} (floor ${fromNode.floorId}) and ${effectiveToNode.id} (floor ${effectiveToNode.floorId}). ` +
          `Graph: ${nodes.length} nodes, ${activeEdges.length} edges, ${verticalEdges.length} vertical edges. ` +
          `From node in graph: ${nodeById.has(fromNode.id)}, To node in graph: ${nodeById.has(effectiveToNode.id)}`,
      );
    }

    const routeNodes = path.nodeIds
      .map(nodeId => nodeById.get(nodeId))
      .filter((n): n is RouteNodeWithFloor => Boolean(n));
    const routeEdges = path.edgeIds
      .map(edgeId => edgeById.get(edgeId))
      .filter((e): e is RouteEdgeWithRelations => Boolean(e));
    const segments = this.splitIntoFloorSegments(routeNodes);
    const floorChanges = this.buildFloorChanges(routeNodes);

    // Record analytics for the built route.
    await this.analyticsService.recordRouteBuilt({
      payload: {
        fromNodeId: fromNode.id,
        toNodeId: effectiveToNode.id,
        floorId: query.floorId ?? null,
        totalDistance: path.totalDistance,
        totalWeight: path.totalWeight,
        edgeIds: path.edgeIds,
        mode,
      },
    });

    return {
      fromNode: this.toRouteNodeResponse(fromNode),
      toNode: this.toRouteNodeResponse(effectiveToNode),
      nodes: routeNodes.map(node => this.toRouteNodeResponse(node)),
      edges: routeEdges.map(edge => this.toRouteEdgeResponse(edge)),
      totalDistance: path.totalDistance,
      totalWeight: path.totalWeight,
      routePath: this.toRoutePath(routeNodes),
      routeSegments: this.toRouteSegments(routeNodes, routeEdges),
      segments,
      floorChanges,
      instructions: this.toRouteInstructions(routeNodes),
      meta: this.createRouteMeta({
        schemaVersion:
          mode === 'emergency' ? 'green-mall-route-emergency-v1' : 'green-mall-route-v2',
        purpose:
          mode === 'emergency'
            ? 'Frontend-ready emergency evacuation route'
            : 'Frontend-ready route between navigation nodes',
        mode,
        emergencyExitUsed,
        routingReport,
      }),
    };
  }

  async buildToStore(query: BuildRouteToStoreQueryDto): Promise<BuildRouteToStoreResponseDto> {
    const trimmedSlug = (query.storeSlug ?? '').trim();
    console.log('[routes] buildToStore start', {
      fromNodeId: query.fromNodeId,
      storeSlug: trimmedSlug,
      storeId: query.storeId,
      storeCode: query.storeCode,
      floorId: query.floorId,
    });

    const storeWhere = this.buildStoreIdentifierWhere(query);
    const store = await this.prisma.store.findFirst({
      where: storeWhere,
      include: routeTargetStoreInclude,
    });

    console.log('[routes] buildToStore store lookup', {
      found: Boolean(store),
      storeId: store?.id,
      floorId: store?.floorId,
      mapObjectsCount: store?.mapObjects?.length ?? 0,
    });

    if (!store) {
      throw new NotFoundException(
        `Store not found for query: ${JSON.stringify({ storeId: query.storeId, storeSlug: trimmedSlug, storeCode: query.storeCode })}`,
      );
    }

    const targetNode = await this.findStoreRouteNode(
      store.id,
      store.floorId ?? undefined,
      query.fromNodeId,
    );

    console.log('[routes] buildToStore targetNode', {
      storeId: store.id,
      floorId: store.floorId,
      targetNodeId: targetNode?.id,
      targetNodeFloorId: targetNode?.floorId,
    });

    if (!targetNode) {
      throw new NotFoundException('У данного магазина нет маршрута');
    }

    const route = await this.build({
      fromNodeId: query.fromNodeId,
      toNodeId: targetNode.id,
    });

    console.log('[routes] buildToStore success', {
      fromNodeId: query.fromNodeId,
      toNodeId: targetNode.id,
      totalDistance: route.totalDistance,
    });

    return {
      fromNode: route.fromNode,
      targetStore: this.toTargetStoreResponse(store, targetNode.id),
      toNode: route.toNode,
      nodes: route.nodes,
      edges: route.edges,
      totalDistance: route.totalDistance,
      totalWeight: route.totalWeight,
      routePath: route.routePath,
      routeSegments: route.routeSegments,
      segments: route.segments,
      floorChanges: route.floorChanges,
      instructions: route.instructions,
      meta: {
        schemaVersion: 'green-mall-route-to-store-v3',
        generatedAt: new Date().toISOString(),
        purpose: 'Frontend-ready route from navigation node to selected store',
        rendering: routeRenderingMeta,
        mode: route.meta.mode,
        emergencyExitUsed: route.meta.emergencyExitUsed,
        routingReport: route.meta.routingReport,
      },
      evacuation: await this.buildEvacuationRoute(targetNode, store.floorId ?? undefined),
    };
  }

  async buildEvacuation(
    query: BuildEvacuationQueryDto,
  ): Promise<RouteToStoreEvacuationDto> {
    const fromNode = await this.prisma.routeNode.findUnique({
      where: { id: query.fromNodeId },
      include: routeNodeInclude,
    });

    if (!fromNode || !fromNode.isActive) {
      throw new NotFoundException('From route node not found');
    }

    const result = await this.buildEvacuationRoute(fromNode, query.floorId);
    if (!result) {
      throw new NotFoundException('No active evacuation stair found');
    }
    if (!result.route) {
      throw new NotFoundException('No route to evacuation stair found');
    }
    return result;
  }

  /**
   * Builds a route from `fromNode` to the nearest active evacuation stair.
   * Without `floorId` the whole active graph (all floors + vertical edges) is
   * used, so the visitor can reach a stair on another floor if needed.
   */
  async buildEvacuationRoute(
    fromNode: RouteNodeWithFloor,
    floorId?: string,
  ): Promise<RouteToStoreEvacuationDto | null> {
    const graphWhere: Prisma.RouteNodeWhereInput = floorId
      ? { floorId, isActive: true }
      : { isActive: true };
    const edgeWhere: Prisma.RouteEdgeWhereInput = floorId
      ? {
          floorId,
          isActive: true,
          fromNode: { isActive: true, floorId },
          toNode: { isActive: true, floorId },
        }
      : {
          isActive: true,
          fromNode: { isActive: true },
          toNode: { isActive: true },
        };

    const [nodes, edges] = await this.prisma.$transaction([
      this.prisma.routeNode.findMany({
        where: graphWhere,
        include: routeNodeInclude,
      }),
      this.prisma.routeEdge.findMany({
        where: edgeWhere,
        include: routeEdgeInclude,
      }),
    ]);

    const nodeById = new Map(nodes.map(node => [node.id, node]));
    const activeEdges = edges.filter(edge => !this.isBlockedEdge(edge));
    const verticalEdges = floorId
      ? []
      : this.buildVerticalEdges(nodes, await this.loadEscalatorSchedule());
    const allEdges = activeEdges.concat(verticalEdges);
    const edgeById = new Map(allEdges.map(edge => [edge.id, edge]));

    const evacuationStairs = nodes.filter(isEvacuationStairNode);

    if (evacuationStairs.length === 0) {
      return null;
    }

    if (!nodeById.has(fromNode.id)) {
      const fallback = nodes.find(n => n.type === RouteNodeType.STORE_ANCHOR);
      if (!fallback) return null;
      fromNode = fallback;
    }

    let bestStair: RouteNodeWithFloor | null = null;
    let bestPath: ShortestPath | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const stair of evacuationStairs) {
      const path = this.findShortestPath({
        nodes,
        edges: allEdges,
        fromNodeId: fromNode.id,
        toNodeId: stair.id,
      });

      if (!path) continue;

      if (path.totalDistance < bestDistance) {
        bestDistance = path.totalDistance;
        bestStair = stair;
        bestPath = path;
      }
    }

    if (!bestStair || !bestPath) {
      return {
        stair: this.toRouteNodeResponse(evacuationStairs[0]),
        route: null,
      };
    }

    const routeNodes = bestPath.nodeIds
      .map(nodeId => nodeById.get(nodeId))
      .filter((n): n is RouteNodeWithFloor => Boolean(n));
    const routeEdges = bestPath.edgeIds
      .map(edgeId => edgeById.get(edgeId))
      .filter((e): e is RouteEdgeWithRelations => Boolean(e));

    return {
      stair: this.toRouteNodeResponse(bestStair),
      route: {
        totalDistance: bestPath.totalDistance,
        routeSegments: this.toRouteSegments(routeNodes, routeEdges),
        segments: this.splitIntoFloorSegments(routeNodes),
        floorChanges: this.buildFloorChanges(routeNodes),
        instructions: this.toRouteInstructions(routeNodes),
        routePath: this.toRoutePath(routeNodes),
      },
    };
  }

  private buildStoreIdentifierWhere(query: BuildRouteToStoreQueryDto): Prisma.StoreWhereInput {
    if (!query.storeId && !query.storeSlug && !query.storeCode) {
      throw new BadRequestException('Provide one of storeId, storeSlug or storeCode');
    }

    const where: Prisma.StoreWhereInput = {
      isActive: true,
      isVisible: true,
      tenant: {
        is: {
          isActive: true,
        },
      },
    };

    if (query.storeId) {
      where.id = query.storeId;
      return where;
    }

    if (query.storeSlug) {
      where.slug = query.storeSlug;
      return where;
    }

    where.OR = [
      { slug: query.storeCode },
      {
        mapObjects: {
          some: {
            routeNodes: {
              some: {
                code: query.storeCode,
                isActive: true,
              },
            },
          },
        },
      },
    ];

    return where;
  }

  private async findStoreRouteNode(storeId: string, floorId?: string, fromNodeId?: string) {
    const exact = await this.prisma.routeNode.findMany({
      where: {
        isActive: true,
        type: {
          in: [RouteNodeType.STORE_ANCHOR, RouteNodeType.ELEVATOR, RouteNodeType.TOILET],
        },
        ...(floorId ? { floorId } : {}),
        mapObject: {
          isActive: true,
          storeId,
        },
      },
      include: routeNodeInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });

    // Если известен стартовый узел маршрута — выбираем якорь магазина,
    // ближайший к нему по плану (а не по primary/sortOrder). Так маршрут
    // от разных входов ведёт к ближайшему входу магазина.
    if (fromNodeId && exact.length > 0) {
      const fromNode = await this.prisma.routeNode.findUnique({
        where: { id: fromNodeId },
        select: { x: true, y: true },
      });
      if (fromNode) {
        let best = exact[0];
        let bestDist = Number.POSITIVE_INFINITY;
        for (const node of exact) {
          const d = Math.hypot(node.x - fromNode.x, node.y - fromNode.y);
          if (d < bestDist) {
            bestDist = d;
            best = node;
          }
        }
        return best;
      }
    }

    const exactPrimary =
      exact.find(node => isPrimaryStoreRelation(node.metadata, 'routeNode', storeId)) ?? exact[0];

    if (exactPrimary) {
      return exactPrimary;
    }

    return null;
  }

  private async getStoreFloorId(storeId: string): Promise<string | undefined> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { floorId: true },
    });
    return store?.floorId ?? undefined;
  }

  private async loadEscalatorSchedule(): Promise<EscalatorSchedule> {
    const setting = await this.prisma.systemSetting.findUnique({
      where: { key: ESCALATOR_SCHEDULE_KEY },
      select: { value: true },
    });
    return normalizeEscalatorSchedule(setting?.value);
  }

  private buildVerticalEdges(
    nodes: RouteNodeWithFloor[],
    escalatorSchedule: EscalatorSchedule = { reverseDays: [] },
  ): RouteEdgeWithRelations[] {
    const NORMAL_VERTICAL_TYPES = new Set(['ELEVATOR', 'ESCALATOR', 'STAIRS']);
    const vertical: RouteEdgeWithRelations[] = [];
    const seenPairs = new Set<string>();
    const escalatorsReversed = isEscalatorReversedOn(new Date(), escalatorSchedule);

    const allowsDirection = (from: RouteNodeWithFloor, to: RouteNodeWithFloor) => {
      if (from.type !== 'STAIRS' && from.type !== 'ESCALATOR') return true;
      const fromFloor = from.floor?.number ?? 0;
      const toFloor = to.floor?.number ?? 0;
      const direction =
        from.type === 'ESCALATOR'
          ? resolveEscalatorDirection(from.direction, escalatorsReversed)
          : from.direction;
      if (toFloor > fromFloor) return direction !== 'DOWN';
      if (toFloor < fromFloor) return direction !== 'UP';
      return true;
    };

    const baseCostFor = (node: RouteNodeWithFloor): number => {
      if (node.type === 'ESCALATOR' || node.type === 'ELEVATOR' || node.type === 'STAIRS') {
        return VERTICAL_BASE_COST_BY_TYPE[node.type];
      }
      return VERTICAL_BASE_COST_BY_TYPE.STAIRS;
    };

    const addPair = (a: RouteNodeWithFloor, b: RouteNodeWithFloor) => {
      if (a.floorId === b.floorId) return;
      const key = [a.id, b.id].sort().join('|');
      if (seenPairs.has(key)) return;
      seenPairs.add(key);
      const baseCost = baseCostFor(a);
      if (allowsDirection(a, b)) {
        vertical.push(this.makeVerticalEdge(a, b, baseCost, false));
      }
      if (allowsDirection(b, a)) {
        vertical.push(this.makeVerticalEdge(b, a, baseCost, false));
      }
    };

    const byCode = new Map<string, RouteNodeWithFloor[]>();
    for (const node of nodes) {
      if (!node.code) continue;
      const key = node.type + ':' + node.code;
      const list = byCode.get(key) ?? [];
      list.push(node);
      byCode.set(key, list);
    }
    for (const group of byCode.values()) {
      const isVerticalCode = group.every(n => NORMAL_VERTICAL_TYPES.has(n.type));
      if (!isVerticalCode) continue;

      // A lift/escalator shaft must be traversed floor by floor. Connecting
      // every pair in the group creates shortcuts such as floor 4 -> floor 1,
      // so the client never receives segments for floors 3 and 2 and cannot
      // animate them. Adjacent entries in the ordered list are the consecutive
      // stops actually served by this vertical connection.
      const orderedStops = [...group].sort(
        (a, b) => (a.floor?.number ?? 0) - (b.floor?.number ?? 0),
      );
      for (let i = 0; i < orderedStops.length - 1; i++) {
        addPair(orderedStops[i], orderedStops[i + 1]);
      }
    }

    return vertical;
  }

  private makeVerticalEdge(
    from: RouteNodeWithFloor,
    to: RouteNodeWithFloor,
    baseCost = 0,
    isBidirectional = true,
  ): RouteEdgeWithRelations {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = (to.z ?? 0) - (from.z ?? 0);
    const distance = Math.max(1, Math.round(Math.hypot(dx, dy, dz)));
    const weight = distance + baseCost;

    return {
      id: `vertical:${from.id}->${to.id}`,
      fromNodeId: from.id,
      toNodeId: to.id,
      floorId: from.floorId,
      label: null,
      isBidirectional,
      distance,
      weight,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      fromNode: from,
      toNode: to,
    } as unknown as RouteEdgeWithRelations;
  }

  private splitIntoFloorSegments(
    nodes: RouteNodeWithFloor[],
  ): { floorNumber: number; floorId: string; points: RoutePathPointDto[] }[] {
    const segments: {
      floorNumber: number;
      floorId: string;
      points: RoutePathPointDto[];
    }[] = [];
    for (const node of nodes) {
      const floorNumber = node.floor?.number ?? 0;
      const floorId = node.floorId;
      const last = segments[segments.length - 1];
      const point = this.toRoutePath([node])[0];
      if (last && last.floorNumber === floorNumber && last.floorId === floorId) {
        last.points.push(point);
      } else {
        segments.push({ floorNumber, floorId, points: [point] });
      }
    }
    return segments;
  }

  private buildFloorChanges(nodes: RouteNodeWithFloor[]): {
    fromFloor: number;
    toFloor: number;
    fromFloorId: string | null;
    toFloorId: string | null;
    nodeCode: string;
    type: string;
  }[] {
    const changes: {
      fromFloor: number;
      toFloor: number;
      fromFloorId: string | null;
      toFloorId: string | null;
      nodeCode: string;
      type: string;
    }[] = [];
    for (let i = 1; i < nodes.length; i++) {
      const prev = nodes[i - 1];
      const cur = nodes[i];
      if (prev.floorId !== cur.floorId) {
        changes.push({
          fromFloor: prev.floor?.number ?? 0,
          toFloor: cur.floor?.number ?? 0,
          fromFloorId: prev.floorId,
          toFloorId: cur.floorId,
          nodeCode: prev.code ?? cur.code ?? '',
          type: prev.type ?? cur.type ?? 'ELEVATOR',
        });
      }
    }
    return changes;
  }
  private findShortestPath(params: {
    nodes: RouteNodeWithFloor[];
    edges: RouteEdgeWithRelations[];
    fromNodeId: string;
    toNodeId: string;
  }): ShortestPath | null {
    if (params.fromNodeId === params.toNodeId) {
      return {
        nodeIds: [params.fromNodeId],
        edgeIds: [],
        totalDistance: 0,
        totalWeight: 0,
      };
    }

    const activeNodeIds = new Set(params.nodes.map(node => node.id));
    const adjacency = new Map<string, GraphConnection[]>();

    for (const nodeId of activeNodeIds) {
      adjacency.set(nodeId, []);
    }

    for (const edge of params.edges) {
      if (!activeNodeIds.has(edge.fromNodeId) || !activeNodeIds.has(edge.toNodeId)) {
        continue;
      }

      const distance = edge.distance ?? 1;
      const cost = edge.weight ?? distance;

      adjacency.get(edge.fromNodeId)?.push({
        toNodeId: edge.toNodeId,
        edgeId: edge.id,
        cost,
        distance,
      });

      if (edge.isBidirectional) {
        adjacency.get(edge.toNodeId)?.push({
          toNodeId: edge.fromNodeId,
          edgeId: edge.id,
          cost,
          distance,
        });
      }
    }

    const distances = new Map<string, number>();
    const previous = new Map<string, PreviousStep>();
    const visited = new Set<string>();

    for (const nodeId of activeNodeIds) {
      distances.set(nodeId, Number.POSITIVE_INFINITY);
    }

    distances.set(params.fromNodeId, 0);

    while (visited.size < activeNodeIds.size) {
      const currentNodeId = this.getClosestUnvisitedNode(distances, visited);

      if (!currentNodeId) {
        break;
      }

      if (currentNodeId === params.toNodeId) {
        break;
      }

      visited.add(currentNodeId);

      for (const connection of adjacency.get(currentNodeId) ?? []) {
        if (visited.has(connection.toNodeId)) {
          continue;
        }

        const nextDistance =
          (distances.get(currentNodeId) ?? Number.POSITIVE_INFINITY) + connection.cost;

        if (nextDistance < (distances.get(connection.toNodeId) ?? Number.POSITIVE_INFINITY)) {
          distances.set(connection.toNodeId, nextDistance);
          previous.set(connection.toNodeId, {
            nodeId: currentNodeId,
            edgeId: connection.edgeId,
            cost: connection.cost,
            distance: connection.distance,
          });
        }
      }
    }

    if ((distances.get(params.toNodeId) ?? Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY) {
      return null;
    }

    return this.restorePath(params.fromNodeId, params.toNodeId, previous);
  }

  private getClosestUnvisitedNode(
    distances: Map<string, number>,
    visited: Set<string>,
  ): string | null {
    let closestNodeId: string | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (const [nodeId, distance] of distances) {
      if (!visited.has(nodeId) && distance < closestDistance) {
        closestNodeId = nodeId;
        closestDistance = distance;
      }
    }

    return closestNodeId;
  }

  private restorePath(
    fromNodeId: string,
    toNodeId: string,
    previous: Map<string, PreviousStep>,
  ): ShortestPath | null {
    const nodeIds = [toNodeId];
    const edgeIds: string[] = [];
    let totalDistance = 0;
    let totalWeight = 0;
    let currentNodeId = toNodeId;

    while (currentNodeId !== fromNodeId) {
      const step = previous.get(currentNodeId);

      if (!step) {
        return null;
      }

      edgeIds.unshift(step.edgeId);
      nodeIds.unshift(step.nodeId);
      totalDistance += step.distance;
      totalWeight += step.cost;
      currentNodeId = step.nodeId;
    }

    return {
      nodeIds,
      edgeIds,
      totalDistance,
      totalWeight,
    };
  }

  private toRouteNodeResponse(node: RouteNodeWithFloor): RouteNodeResponseDto {
    return {
      id: node.id,
      floorId: node.floorId,
      type: node.type,
      name: node.name,
      code: node.code,
      direction: node.direction,
      x: node.x,
      y: node.y,
      z: node.z,
      rotationX: node.rotationX,
      rotationY: node.rotationY,
      rotationZ: node.rotationZ,
      scaleX: node.scaleX,
      scaleY: node.scaleY,
      scaleZ: node.scaleZ,
      mapObjectId: node.mapObjectId,
      metadata: node.metadata,
      sortOrder: node.sortOrder,
      isActive: node.isActive,
      floor: node.floor,
      createdAt: node.createdAt,
      updatedAt: node.updatedAt,
    };
  }

  private toRouteEdgeResponse(edge: RouteEdgeWithRelations): RouteEdgeResponseDto {
    return {
      id: edge.id,
      type: edge.type,
      floorId: edge.floorId,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      distance: edge.distance,
      weight: edge.weight,
      isBidirectional: edge.isBidirectional,
      metadata: edge.metadata,
      isActive: edge.isActive,
      floor: edge.floor,
      fromNode: this.toRouteNodeResponse(edge.fromNode),
      toNode: this.toRouteNodeResponse(edge.toNode),
      createdAt: edge.createdAt,
      updatedAt: edge.updatedAt,
    };
  }

  private toRoutePath(nodes: RouteNodeWithFloor[]): RoutePathPointDto[] {
    return nodes.map(node => ({
      nodeId: node.id,
      type: node.type,
      name: this.getNodeLabel(node),
      code: node.code,
      x: node.x,
      y: node.y,
      z: node.z ?? 0,
      floorId: node.floorId,
      floorNumber: node.floor.number,
      mapObjectId: node.mapObjectId,
      sortOrder: node.sortOrder,
    }));
  }

  private toRouteSegments(
    nodes: RouteNodeWithFloor[],
    edges: RouteEdgeWithRelations[],
  ): RouteSegmentDto[] {
    const segments: RouteSegmentDto[] = [];

    for (let index = 0; index < edges.length; index += 1) {
      const edge = edges[index];
      const fromNode = nodes[index];
      const toNode = nodes[index + 1];

      if (!fromNode || !toNode) {
        continue;
      }

      segments.push({
        edgeId: edge.id,
        fromNodeId: fromNode.id,
        toNodeId: toNode.id,
        from: {
          x: fromNode.x,
          y: fromNode.y,
          z: fromNode.z ?? 0,
        },
        to: {
          x: toNode.x,
          y: toNode.y,
          z: toNode.z ?? 0,
        },
        distance: edge.distance ?? edge.weight ?? 1,
        weight: edge.weight ?? edge.distance ?? 1,
        isBidirectional: edge.isBidirectional,
        floorId: edge.floorId,
        label: this.getRouteEdgeLabel(edge),
      });
    }

    return segments;
  }

  private toRouteInstructions(nodes: RouteNodeWithFloor[]): RouteInstructionDto[] {
    return nodes.map((node, index) => {
      const label = this.getNodeLabel(node);
      const isFirst = index === 0;
      const isLast = index === nodes.length - 1;

      if (isFirst) {
        return {
          order: index + 1,
          type: 'START',
          title: `Начните маршрут от: ${label}`,
          description: 'Стартовая точка маршрута.',
          nodeId: node.id,
          x: node.x,
          y: node.y,
          z: node.z ?? 0,
        };
      }

      if (isLast) {
        return {
          order: index + 1,
          type: 'ARRIVE',
          title: `Вы прибыли: ${label}`,
          description: 'Конечная точка маршрута.',
          nodeId: node.id,
          x: node.x,
          y: node.y,
          z: node.z ?? 0,
        };
      }

      return {
        order: index + 1,
        type: 'MOVE',
        title: `Двигайтесь к: ${label}`,
        description: 'Продолжайте движение к следующей точке маршрута.',
        nodeId: node.id,
        x: node.x,
        y: node.y,
        z: node.z ?? 0,
      };
    });
  }

  private createRouteMeta(params: {
    schemaVersion: string;
    purpose: string;
    mode?: 'normal' | 'emergency';
    emergencyExitUsed?: string | null;
    routingReport?: Record<string, unknown> | null;
  }): RouteMetaDto {
    return {
      schemaVersion: params.schemaVersion,
      generatedAt: new Date().toISOString(),
      purpose: params.purpose,
      rendering: routeRenderingMeta,
      mode: params.mode ?? 'normal',
      emergencyExitUsed: params.emergencyExitUsed ?? null,
      routingReport: params.routingReport ?? null,
    };
  }

  private async loadRoutingConfig(): Promise<RoutingConfig> {
    const value = await this.prisma.systemSetting.findUnique({
      where: { key: 'routing.adaptive' },
      select: { value: true },
    });

    const raw = value?.value;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { enabled: false, overloadThreshold: 30 };
    }
    const threshold = raw.overloadThreshold;
    return {
      enabled: raw.enabled !== false,
      overloadThreshold: typeof threshold === 'number' && Number.isSafeInteger(threshold)
        && threshold > 0 ? threshold : 30,
    };
  }

  private async chooseTransfer(
    baseline: ShortestPath,
    nodes: RouteNodeWithFloor[],
    corridors: RouteEdgeWithRelations[],
    vertical: RouteEdgeWithRelations[],
  ) {
    const routingReport: Record<string, unknown> = {};
    const original = { path: baseline, routingReport };
    const byId = new Map(vertical.map(edge => [edge.id, edge]));
    const transfers = baseline.edgeIds.flatMap(id => byId.get(id) ?? []);
    if (!transfers.some(edge => edge.fromNode.type === 'ELEVATOR')) return original;

    const config = await this.loadRoutingConfig();
    if (!config.enabled) return original;

    const keys = new Map<string, string>();
    for (const edge of vertical) {
      const { type, code } = edge.fromNode;
      if (code && (type === 'ELEVATOR' || type === 'STAIRS')) {
        keys.set(edge.id, type + ':' + code);
      }
    }
    const usage = await this.analyticsService.countRecentUsage(keys);
    const congested = (edge: RouteEdgeWithRelations) =>
      (usage.get(keys.get(edge.id) ?? '') ?? 0) >= config.overloadThreshold;
    const busy = transfers.filter(edge => edge.fromNode.type === 'ELEVATOR' && congested(edge));
    if (!busy.length) return original;

    routingReport.overloaded = [...new Set(busy.map(edge => keys.get(edge.id)))];
    routingReport.rerouted = false;
    const pair = (edge: RouteEdgeWithRelations) =>
      [edge.fromNode.floorId, edge.toNode.floorId].sort().join('|');
    const replaced = new Set(busy.map(pair));
    const retained = new Set(transfers.filter(edge => !busy.includes(edge)).map(edge => edge.id));

    // Only replace congested legs. Keep the same ordered floor visits even for 2 -> 1 -> 2.
    const alternatives = vertical.filter(edge =>
      replaced.has(pair(edge)) && edge.fromNode.type === 'STAIRS' && !congested(edge)
      && !isEvacuationStairNode(edge.fromNode) && !isEvacuationStairNode(edge.toNode));
    if (!alternatives.length) return original;
    const candidate = this.findShortestPath({
      nodes,
      edges: [...corridors, ...vertical.filter(edge => retained.has(edge.id)), ...alternatives],
      fromNodeId: baseline.nodeIds[0],
      toNodeId: baseline.nodeIds[baseline.nodeIds.length - 1],
    });
    if (!candidate || candidate.totalDistance > baseline.totalDistance * 1.2) return original;
    const changes = candidate.edgeIds.flatMap(id => byId.get(id) ?? []);
    if (changes.length !== transfers.length || changes.some((edge, i) =>
      edge.fromNode.floorId !== transfers[i].fromNode.floorId ||
      edge.toNode.floorId !== transfers[i].toNode.floorId ||
      (busy.includes(transfers[i]) ? !alternatives.includes(edge) : edge.id !== transfers[i].id))) return original;
    routingReport.rerouted = true;
    return { path: candidate, routingReport };
  }

  private findNearestExitNode(
    fromNode: RouteNodeWithFloor,
    nodes: RouteNodeWithFloor[],
    edges: RouteEdgeWithRelations[],
  ): RouteNodeWithFloor | null {
    const exitNodes = nodes.filter(node => node.isActive && node.type === RouteNodeType.EXIT);

    if (exitNodes.length === 0) {
      return null;
    }

    let best = exitNodes[0];
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const exitNode of exitNodes) {
      const candidate = this.findShortestPath({
        nodes,
        edges,
        fromNodeId: fromNode.id,
        toNodeId: exitNode.id,
      });

      if (!candidate) {
        continue;
      }

      if (candidate.totalDistance < bestDistance) {
        best = exitNode;
        bestDistance = candidate.totalDistance;
      }
    }

    return bestDistance === Number.POSITIVE_INFINITY ? null : best;
  }

  private getNodeLabel(node: RouteNodeWithFloor): string {
    return node.name ?? node.code ?? node.id;
  }

  private getRouteEdgeLabel(edge: RouteEdgeWithRelations): string | null {
    if (
      edge.metadata &&
      typeof edge.metadata === 'object' &&
      !Array.isArray(edge.metadata) &&
      'label' in edge.metadata &&
      typeof edge.metadata.label === 'string'
    ) {
      return edge.metadata.label;
    }

    return null;
  }

  private toTargetStoreResponse(
    store: RouteTargetStore,
    primaryRouteNodeId: string,
  ): RouteToStoreTargetStoreDto {
    const mapObjectIds = store.mapObjects.map(object => object.id);
    const routeNodeIds = store.mapObjects.flatMap(object => object.routeNodes.map(node => node.id));
    const primaryRouteMapObject = store.mapObjects.find(object =>
      object.routeNodes.some(node => node.id === primaryRouteNodeId),
    );
    const primaryMapObject =
      store.mapObjects.find(object =>
        isPrimaryStoreRelation(object.metadata, 'mapObject', store.id),
      ) ??
      primaryRouteMapObject ??
      store.mapObjects[0] ??
      null;

    return {
      id: store.id,
      name: store.name,
      slug: store.slug,
      description: store.description,
      roomNumber: store.roomNumber,
      categoryId: store.categoryId,
      category: store.category,
      mapObjectIds,
      routeNodeIds,
      primaryMapObjectId: primaryMapObject?.id ?? null,
      primaryRouteNodeId,
      searchKeywords: store.searchKeywords,
    };
  }

  private isBlockedEdge(edge: RouteEdgeWithRelations): boolean {
    const metadata = edge.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return false;
    }
    return (metadata as Record<string, unknown>).blocked === true;
  }
}

type RoutingConfig = {
  overloadThreshold: number;
  enabled: boolean;
};
