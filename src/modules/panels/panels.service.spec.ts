import { NotFoundException } from '@nestjs/common';
import { PanelStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PanelStatusBroadcasterService } from './panel-status-broadcaster.service';
import { PanelsService } from './panels.service';

describe('PanelsService.heartbeat', () => {
  const prisma = {
    panel: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };

  const broadcaster = {
    publishPanelStatus: jest.fn(),
  } as unknown as PanelStatusBroadcasterService;

  const service = new PanelsService(prisma as unknown as PrismaService, broadcaster);

  beforeEach(() => jest.clearAllMocks());

  it('throws NotFoundException when the panel does not exist', async () => {
    prisma.panel.findUnique.mockResolvedValue(null);

    await expect(service.heartbeat('missing', {})).rejects.toThrow(NotFoundException);
    expect(prisma.panel.update).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when the panel is inactive', async () => {
    prisma.panel.findUnique.mockResolvedValue({ id: 'p1', isActive: false });

    await expect(service.heartbeat('p1', {})).rejects.toThrow(NotFoundException);
    expect(prisma.panel.update).not.toHaveBeenCalled();
  });

  it('refreshes lastSeenAt, applies status/appVersion and broadcasts', async () => {
    const updated = {
      id: 'p1',
      code: 'panel-one',
      status: PanelStatus.ONLINE,
      lastSeenAt: new Date('2026-10-26T10:00:00.000Z'),
      usedAt: null,
      isActive: true,
    };
    prisma.panel.findUnique.mockResolvedValue({ id: 'p1', isActive: true });
    prisma.panel.update.mockResolvedValue(updated);

    const before = Date.now();
    const result = await service.heartbeat('p1', {
      status: PanelStatus.ONLINE,
      appVersion: '1.2.3',
    });
    const after = Date.now();

    expect(prisma.panel.update).toHaveBeenCalledTimes(1);
    const call = prisma.panel.update.mock.calls[0] as unknown as Array<{
      where: { id: string };
      data: Record<string, unknown>;
      select: Record<string, boolean>;
    }>;
    expect(call[0].where).toEqual({ id: 'p1' });
    expect(call[0].data.status).toBe(PanelStatus.ONLINE);
    expect(call[0].data.appVersion).toBe('1.2.3');
    const dataLastSeen = call[0].data.lastSeenAt as Date;
    expect(dataLastSeen).toBeInstanceOf(Date);
    expect(dataLastSeen.getTime()).toBeGreaterThanOrEqual(before);
    expect(dataLastSeen.getTime()).toBeLessThanOrEqual(after);
    expect(call[0].select).toEqual(
      expect.objectContaining({
        id: true,
        code: true,
        status: true,
        lastSeenAt: true,
        usedAt: true,
        isActive: true,
      }),
    );

    expect(broadcaster.publishPanelStatus).toHaveBeenCalledWith({
      id: 'p1',
      code: 'panel-one',
      status: PanelStatus.ONLINE,
      lastSeenAt: updated.lastSeenAt,
      usedAt: null,
      isActive: true,
    });

    expect(result.panel).toEqual({
      id: 'p1',
      code: 'panel-one',
      status: PanelStatus.ONLINE,
      lastSeenAt: updated.lastSeenAt,
      usedAt: null,
      isActive: true,
    });
    expect(result.processedAt).toBeInstanceOf(Date);
  });

  it('omits status/appVersion from the update payload when not supplied', async () => {
    const updated = {
      id: 'p1',
      code: 'panel-one',
      status: PanelStatus.OFFLINE,
      lastSeenAt: new Date('2026-10-26T10:00:00.000Z'),
      usedAt: null,
      isActive: true,
    };
    prisma.panel.findUnique.mockResolvedValue({ id: 'p1', isActive: true });
    prisma.panel.update.mockResolvedValue(updated);

    await service.heartbeat('p1', {});

    const data = (
      prisma.panel.update.mock.calls[0] as Array<{
        data: Record<string, unknown>;
      }>
    )[0].data;
    expect(data.status).toBeUndefined();
    expect(data.appVersion).toBeUndefined();
    expect(data.lastSeenAt).toBeInstanceOf(Date);
  });
});


describe('PanelsService.findPublicByRouteNodeId', () => {
  const prisma = {
    panel: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    routeNode: { findUnique: jest.fn() },
    mapObject: { findFirst: jest.fn(), findUnique: jest.fn() },
  };
  const broadcaster = {
    publishPanelStatus: jest.fn(),
  } as unknown as PanelStatusBroadcasterService;
  const service = new PanelsService(prisma as unknown as PrismaService, broadcaster);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.panel.findUnique.mockResolvedValue(null);
    prisma.panel.findFirst.mockResolvedValue(null);
    prisma.routeNode.findUnique.mockResolvedValue(null);
    prisma.mapObject.findFirst.mockResolvedValue(null);
    prisma.mapObject.findUnique.mockResolvedValue(null);
  });

  it('returns a registered Panel first', async () => {
    prisma.panel.findUnique.mockResolvedValue({
      id: 'panel-1',
      code: 'p1',
      name: 'Панель',
      floorId: 'f1',
    });

    await expect(service.findPublicByRouteNodeId('node-1')).resolves.toEqual({
      id: 'panel-1',
      code: 'p1',
      name: 'Панель',
      floorId: 'f1',
      source: 'PANEL',
    });
    expect(prisma.routeNode.findUnique).not.toHaveBeenCalled();
  });

  it('resolves a Panel through a map object id', async () => {
    prisma.panel.findFirst.mockResolvedValue({
      id: 'panel-2',
      code: 'p2',
      name: 'Панель 2',
      floorId: 'f1',
    });

    await expect(service.findPublicByRouteNodeId('map-object-1')).resolves.toEqual({
      id: 'panel-2',
      code: 'p2',
      name: 'Панель 2',
      floorId: 'f1',
      source: 'PANEL',
    });
  });

  it('falls back to a PANEL route node (стойка) when no Panel exists', async () => {
    prisma.routeNode.findUnique.mockResolvedValue({
      id: 'node-1',
      type: 'PANEL',
      name: 'Стойка',
      code: 'PANEL_1',
      floorId: 'f1',
      mapObjectId: 'map-1',
      mapObject: { id: 'map-1', name: 'Панель навигации 1', floorId: 'f1', externalObjectId: 'floor-1-panel-1', metadata: { sceneRole: 'navigation-panel' } },
    });

    await expect(service.findPublicByRouteNodeId('node-1')).resolves.toEqual({
      id: null,
      code: 'PANEL_1',
      name: 'Стойка',
      floorId: 'f1',
      source: 'ROUTE_NODE',
    });
  });

  it('falls back to a navigation-panel map object on the node floor', async () => {
    prisma.routeNode.findUnique.mockResolvedValue({
      id: 'route-1',
      type: 'ROUTE_POINT',
      name: 'Точка',
      code: null,
      floorId: 'f1',
      mapObjectId: null,
      mapObject: null,
    });
    prisma.mapObject.findFirst.mockResolvedValue({
      id: 'map-nav',
      name: 'Панель навигации 1',
      floorId: 'f1',
      externalObjectId: 'floor-1-panel-1',
      metadata: { sceneRole: 'navigation-panel' },
    });

    await expect(service.findPublicByRouteNodeId('route-1')).resolves.toEqual({
      id: null,
      code: 'floor-1-panel-1',
      name: 'Панель навигации 1',
      floorId: 'f1',
      source: 'NAVIGATION_PANEL',
    });
  });

  it('falls back when the supplied id is a navigation-panel map object', async () => {
    prisma.mapObject.findUnique.mockResolvedValue({
      id: 'map-nav',
      name: 'Панель навигации 1',
      floorId: 'f1',
      externalObjectId: null,
      metadata: { sceneRole: 'navigation-panel' },
    });

    await expect(service.findPublicByRouteNodeId('map-nav')).resolves.toEqual({
      id: null,
      code: 'navigation-panel-map-nav',
      name: 'Панель навигации 1',
      floorId: 'f1',
      source: 'NAVIGATION_PANEL',
    });
  });

  it('still throws when neither Panel, route node nor navigation panel exists', async () => {
    await expect(service.findPublicByRouteNodeId('missing')).rejects.toThrow(NotFoundException);
  });
});
