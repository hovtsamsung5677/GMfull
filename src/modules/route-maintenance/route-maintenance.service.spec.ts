import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { RouteMaintenanceService } from './route-maintenance.service';

describe('RouteMaintenanceService', () => {
  const prisma = {
    routeEdge: {
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    routeNode: {
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
  };

  const service = new RouteMaintenanceService(prisma as unknown as PrismaService);

  beforeEach(() => jest.clearAllMocks());

  describe('blockEdge', () => {
    it('throws when the edge does not exist', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue(null);

      await expect(service.blockEdge('missing', {})).rejects.toThrow(NotFoundException);
      expect(prisma.routeEdge.update).not.toHaveBeenCalled();
    });

    it('sets blocked=true, default reason and blockedAt, preserving other metadata', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue({
        id: 'e1',
        fromNodeId: 'n1',
        toNodeId: 'n2',
        metadata: { note: 'keep-me' },
      });
      prisma.routeEdge.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'e1',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          metadata: data.metadata,
        }),
      );

      const result = await service.blockEdge('e1', {});

      const call = prisma.routeEdge.update.mock.calls[0][0] as unknown as {
        where: { id: string };
        data: { metadata: Record<string, unknown> };
      };
      expect(call.where).toEqual({ id: 'e1' });
      expect(call.data.metadata).toEqual(
        expect.objectContaining({
          note: 'keep-me',
          blocked: true,
          blockReason: 'maintenance',
          blockedAt: expect.any(String),
        }),
      );
      expect(result.block).toEqual(
        expect.objectContaining({ blocked: true, reason: 'maintenance' }),
      );
      expect(result.block.blockedAt).not.toBeNull();
    });

    it('uses the provided reason and blockedUntil', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue({ id: 'e1', metadata: null });
      prisma.routeEdge.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'e1',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          metadata: data.metadata,
        }),
      );

      const result = await service.blockEdge('e1', {
        reason: 'repair',
        blockedUntil: '2026-12-31T00:00:00.000Z',
      });

      expect(result.block.reason).toBe('repair');
      expect(result.block.blockedUntil).toBe('2026-12-31T00:00:00.000Z');
    });

    it('treats non-object metadata as empty', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue({ id: 'e1', metadata: [1, 2, 3] });
      prisma.routeEdge.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'e1',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          metadata: data.metadata,
        }),
      );

      const result = await service.blockEdge('e1', {});

      expect(result.metadata).toEqual(
        expect.objectContaining({ blocked: true, blockReason: 'maintenance' }),
      );
      expect(result.metadata).not.toHaveProperty('0');
    });
  });

  describe('unblockEdge', () => {
    it('throws when the edge does not exist', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue(null);

      await expect(service.unblockEdge('missing')).rejects.toThrow(NotFoundException);
    });

    it('clears block flags and keeps unrelated metadata', async () => {
      prisma.routeEdge.findUnique.mockResolvedValue({
        id: 'e1',
        metadata: {
          blocked: true,
          blockReason: 'repair',
          blockedUntil: '2026-12-31T00:00:00.000Z',
          blockedAt: '2026-11-30T00:00:00.000Z',
          note: 'keep',
        },
      });
      prisma.routeEdge.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'e1',
          fromNodeId: 'n1',
          toNodeId: 'n2',
          metadata: data.metadata,
        }),
      );

      const result = await service.unblockEdge('e1');

      expect(result.block).toEqual({
        blocked: false,
        reason: null,
        blockedAt: null,
        blockedUntil: null,
      });
      expect(result.metadata).toEqual({ blocked: false, note: 'keep' });
    });
  });

  describe('blockNode / unblockNode', () => {
    it('throws when the node does not exist', async () => {
      prisma.routeNode.findUnique.mockResolvedValue(null);

      await expect(service.blockNode('missing', {})).rejects.toThrow(NotFoundException);
      await expect(service.unblockNode('missing')).rejects.toThrow(NotFoundException);
      expect(prisma.routeNode.update).not.toHaveBeenCalled();
    });

    it('blocks a node and reports type and code', async () => {
      prisma.routeNode.findUnique.mockResolvedValue({
        id: 'n1',
        type: 'ROUTE_POINT',
        code: 'NODE-1',
        metadata: null,
      });
      prisma.routeNode.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'n1',
          type: 'ROUTE_POINT',
          code: 'NODE-1',
          metadata: data.metadata,
        }),
      );

      const result = await service.blockNode('n1', { reason: 'cleaning' });

      expect(result).toEqual(
        expect.objectContaining({
          id: 'n1',
          type: 'ROUTE_POINT',
          code: 'NODE-1',
        }),
      );
      expect(result.block.blocked).toBe(true);
      expect(result.block.reason).toBe('cleaning');
    });

    it('unblocks a node and clears the reason', async () => {
      prisma.routeNode.findUnique.mockResolvedValue({
        id: 'n1',
        type: 'ROUTE_POINT',
        code: null,
        metadata: { blocked: true, blockReason: 'cleaning', note: 'x' },
      });
      prisma.routeNode.update.mockImplementation(
        async ({ data }: { data: { metadata: Record<string, unknown> } }) => ({
          id: 'n1',
          type: 'ROUTE_POINT',
          code: null,
          metadata: data.metadata,
        }),
      );

      const result = await service.unblockNode('n1');

      expect(result.code).toBeNull();
      expect(result.block.blocked).toBe(false);
      expect(result.metadata).toEqual({ blocked: false, note: 'x' });
    });
  });

  describe('listBlocked', () => {
    it('queries only blocked edges ordered by creation time', async () => {
      prisma.routeEdge.findMany.mockResolvedValue([
        { id: 'e1', fromNodeId: 'n1', toNodeId: 'n2', metadata: { blocked: true } },
      ]);

      const result = await service.listBlockedEdges();

      expect(prisma.routeEdge.findMany).toHaveBeenCalledWith({
        where: { metadata: { path: ['blocked'], equals: true } },
        orderBy: { createdAt: 'desc' },
      });
      expect(result).toHaveLength(1);
      expect(result[0].block.blocked).toBe(true);
    });

    it('queries only blocked nodes ordered by creation time', async () => {
      prisma.routeNode.findMany.mockResolvedValue([
        { id: 'n1', type: 'ROUTE_POINT', code: null, metadata: { blocked: false } },
      ]);

      const result = await service.listBlockedNodes();

      expect(prisma.routeNode.findMany).toHaveBeenCalledWith({
        where: { metadata: { path: ['blocked'], equals: true } },
        orderBy: { createdAt: 'desc' },
      });
      expect(result[0].block.blocked).toBe(false);
    });
  });
});