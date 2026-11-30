import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from '../../modules/auth/dto/login.dto';
import { CreateUserDto } from '../../modules/users/dto/create-user.dto';
import { CreateStoreDto } from '../../modules/stores/dto/create-store.dto';
import { CreateCategoryDto } from '../../modules/categories/dto/create-category.dto';
import { CreateFloorDto } from '../../modules/floors/dto/create-floor.dto';
import { CreateTenantDto } from '../../modules/tenants/dto/create-tenant.dto';
import { CreatePromotionDto } from '../../modules/promotions/dto/create-promotion.dto';
import { CreateRouteNodeDto } from '../../modules/route-nodes/dto/create-route-node.dto';
import { CreateSharedRouteBodyDto } from '../../modules/shared-routes/dto/create-shared-route-body.dto';
import { CreateHeaderBannerDto } from '../../modules/header-banners/dto/create-header-banner.dto';
import { UpsertSystemSettingDto } from '../../modules/system-settings/dto/system-setting.dto';
import { StoreSearchQueryDto } from '../../modules/stores/dto/store-search-query.dto';
import { BuildRouteQueryDto } from '../../modules/routes/dto/build-route-query.dto';
import { BuildRouteToStoreQueryDto } from '../../modules/routes/dto/build-route-to-store-query.dto';

type DtoClass = new () => object;

function makeInstance(cls: DtoClass, payload: Record<string, unknown>) {
  return plainToInstance(cls as ClassConstructor<Record<string, unknown>>, payload);
}

async function validateDto(cls: DtoClass, payload: Record<string, unknown>) {
  const instance = makeInstance(cls, payload);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

async function expectValid(cls: DtoClass, payload: Record<string, unknown>) {
  const errors = await validateDto(cls, payload);
  expect(errors).toHaveLength(0);
}

async function expectInvalid(cls: DtoClass, payload: Record<string, unknown>) {
  const errors = await validateDto(cls, payload);
  expect(errors.length).toBeGreaterThan(0);
}

const CUID = 'clx0000000000000000000000';
const UUID = '123e4567-e89b-42d3-a456-426614174000';

describe('DTO validation against malformed input', () => {
  describe('LoginDto', () => {
    it('accepts a valid email and password', async () => {
      await expectValid(LoginDto, { email: 'admin@greenmall.local', password: 'Admin12345!' });
    });

    it('rejects a non-email login', async () => {
      await expectInvalid(LoginDto, { email: 'admin', password: 'Admin12345!' });
    });

    it('rejects an empty password', async () => {
      await expectInvalid(LoginDto, { email: 'admin@greenmall.local', password: '' });
    });

    it('rejects a password shorter than 8 characters', async () => {
      await expectInvalid(LoginDto, { email: 'admin@greenmall.local', password: '1234567' });
    });

    it('rejects a non-string password', async () => {
      await expectInvalid(LoginDto, { email: 'admin@greenmall.local', password: 12345678 });
    });

    it('rejects unknown fields', async () => {
      await expectInvalid(LoginDto, {
        email: 'admin@greenmall.local',
        password: 'Admin12345!',
        isAdmin: true,
      });
    });
  });

  describe('CreateUserDto', () => {
    it('accepts a valid payload', async () => {
      await expectValid(CreateUserDto, {
        email: 'manager@greenmall.local',
        password: 'StrongPass123!',
        fullName: 'Manager',
        roleId: CUID,
      });
    });

    it('rejects a missing roleId', async () => {
      await expectInvalid(CreateUserDto, {
        email: 'manager@greenmall.local',
        password: 'StrongPass123!',
      });
    });

    it('rejects a short password', async () => {
      await expectInvalid(CreateUserDto, {
        email: 'manager@greenmall.local',
        password: 'short',
        roleId: CUID,
      });
    });

    it('rejects a non-boolean isActive', async () => {
      await expectInvalid(CreateUserDto, {
        email: 'manager@greenmall.local',
        password: 'StrongPass123!',
        roleId: CUID,
        isActive: 'maybe',
      });
    });
  });

  describe('CreateStoreDto', () => {
    it('accepts a minimal payload', async () => {
      await expectValid(CreateStoreDto, { name: 'GREEN Coffee' });
    });

    it('rejects a missing name', async () => {
      await expectInvalid(CreateStoreDto, {});
    });

    it('rejects a name longer than 160 characters', async () => {
      await expectInvalid(CreateStoreDto, { name: 'a'.repeat(161) });
    });

    it('rejects a malformed email', async () => {
      await expectInvalid(CreateStoreDto, { name: 'GREEN', email: 'not-an-email' });
    });

    it('rejects a malformed tenantId', async () => {
      await expectInvalid(CreateStoreDto, { name: 'GREEN', tenantId: 'tenant-1' });
    });

    it('accepts a CUID identifier', async () => {
      await expectValid(CreateStoreDto, { name: 'GREEN', tenantId: CUID });
    });

    it('accepts a UUID identifier', async () => {
      await expectValid(CreateStoreDto, { name: 'GREEN', floorId: UUID });
    });

    it('rejects duplicate mapObjectIds', async () => {
      await expectInvalid(CreateStoreDto, { name: 'GREEN', mapObjectIds: [CUID, CUID] });
    });

    it('rejects more than 200 mapObjectIds', async () => {
      await expectInvalid(CreateStoreDto, {
        name: 'GREEN',
        mapObjectIds: Array.from({ length: 201 }, () => CUID),
      });
    });

    it('rejects a non-object workingHours', async () => {
      await expectInvalid(CreateStoreDto, { name: 'GREEN', workingHours: 'mon-fri' });
    });

    it('treats yes/1/on as true and no/0/off as false', async () => {
      await expectValid(CreateStoreDto, { name: 'GREEN', isActive: 'yes' });
      expect(makeInstance(CreateStoreDto, { name: 'GREEN', isActive: 'yes' }).isActive).toBe(true);
      expect(makeInstance(CreateStoreDto, { name: 'GREEN', isActive: 'off' }).isActive).toBe(false);
    });

    it('rejects an unrecognized boolean string instead of silently coercing', async () => {
      await expectInvalid(CreateStoreDto, { name: 'GREEN', isActive: 'sometimes' });
    });
  });

  describe('CreateCategoryDto', () => {
    it('accepts a name only', async () => {
      await expectValid(CreateCategoryDto, { name: 'Clothing' });
    });

    it('rejects an empty name', async () => {
      await expectInvalid(CreateCategoryDto, { name: '' });
    });

    it('rejects a negative sortOrder', async () => {
      await expectInvalid(CreateCategoryDto, { name: 'Clothing', sortOrder: -1 });
    });

    it('rejects a non-integer sortOrder', async () => {
      await expectInvalid(CreateCategoryDto, { name: 'Clothing', sortOrder: 1.5 });
    });
  });

  describe('CreateFloorDto', () => {
    it('accepts number and name', async () => {
      await expectValid(CreateFloorDto, { number: 1, name: 'First floor' });
    });

    it('rejects a zero floor number', async () => {
      await expectInvalid(CreateFloorDto, { number: 0, name: 'Ground' });
    });

    it('rejects a non-numeric floor number', async () => {
      await expectInvalid(CreateFloorDto, { number: '1', name: 'First floor' });
    });

    it('rejects a non-positive width', async () => {
      await expectInvalid(CreateFloorDto, { number: 1, name: 'First', width: 0 });
    });

    it('rejects a non-object metadata', async () => {
      await expectInvalid(CreateFloorDto, { number: 1, name: 'First', metadata: [] });
    });
  });

  describe('CreateTenantDto', () => {
    it('accepts a name only', async () => {
      await expectValid(CreateTenantDto, { name: 'GREEN Fashion' });
    });

    it('rejects a missing name', async () => {
      await expectInvalid(CreateTenantDto, {});
    });

    it('rejects a malformed email', async () => {
      await expectInvalid(CreateTenantDto, { name: 'GREEN', email: 'green@' });
    });
  });

  describe('CreatePromotionDto', () => {
    const base = { title: 'Sale', slug: 'sale' };

    it('accepts a minimal payload', async () => {
      await expectValid(CreatePromotionDto, base);
    });

    it('rejects an empty title', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, title: '' });
    });

    it('rejects an empty slug', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, slug: '' });
    });

    it('rejects a javascript: buttonUrl', async () => {
      await expectInvalid(CreatePromotionDto, {
        ...base,
        buttonUrl: 'javascript:alert(1)',
      });
    });

    it('accepts a relative path and an https url', async () => {
      await expectValid(CreatePromotionDto, { ...base, buttonUrl: '/stores/sportmaster' });
      await expectValid(CreatePromotionDto, { ...base, buttonUrl: 'https://example.com/x' });
    });

    it('rejects a malformed startsAt date', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, startsAt: 'yesterday' });
    });

    it('rejects a negative sortOrder', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, sortOrder: -5 });
    });

    it('rejects a sortOrder above one million', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, sortOrder: 1_000_001 });
    });

    it('rejects a non-object metadata', async () => {
      await expectInvalid(CreatePromotionDto, { ...base, metadata: 'nope' });
    });
  });

  describe('CreateRouteNodeDto', () => {
    const base = { floorId: CUID, x: 10, y: 20 };

    it('accepts a minimal payload', async () => {
      await expectValid(CreateRouteNodeDto, base);
    });

    it('rejects a missing floorId', async () => {
      await expectInvalid(CreateRouteNodeDto, { x: 10, y: 20 });
    });

    it('rejects a non-numeric x', async () => {
      await expectInvalid(CreateRouteNodeDto, { ...base, x: 'abc' });
    });

    it('rejects a fractional y', async () => {
      await expectInvalid(CreateRouteNodeDto, { ...base, y: 1.5 });
    });

    it('rejects an unknown node type', async () => {
      await expectInvalid(CreateRouteNodeDto, { ...base, type: 'TELEPORT' });
    });

    it('rejects a negative sortOrder', async () => {
      await expectInvalid(CreateRouteNodeDto, { ...base, sortOrder: -1 });
    });

    it('accepts a numeric string for x through the transform', async () => {
      await expectValid(CreateRouteNodeDto, { ...base, x: '42' });
    });
  });

  describe('CreateSharedRouteBodyDto', () => {
    it('accepts a payload with ttlMinutes', async () => {
      await expectValid(CreateSharedRouteBodyDto, { payload: { a: 1 }, ttlMinutes: 15 });
    });

    it('rejects a missing payload', async () => {
      await expectInvalid(CreateSharedRouteBodyDto, {});
    });

    it('rejects ttlMinutes of zero', async () => {
      await expectInvalid(CreateSharedRouteBodyDto, { payload: {}, ttlMinutes: 0 });
    });

    it('rejects ttlMinutes above one week', async () => {
      await expectInvalid(CreateSharedRouteBodyDto, {
        payload: {},
        ttlMinutes: 60 * 24 * 7 + 1,
      });
    });

    it('rejects a fractional ttlMinutes', async () => {
      await expectInvalid(CreateSharedRouteBodyDto, { payload: {}, ttlMinutes: 1.5 });
    });
  });

  describe('CreateHeaderBannerDto', () => {
    it('accepts a title only', async () => {
      await expectValid(CreateHeaderBannerDto, { title: 'Opening' });
    });

    it('rejects an empty title', async () => {
      await expectInvalid(CreateHeaderBannerDto, { title: '' });
    });

    it('rejects a negative sortOrder', async () => {
      await expectInvalid(CreateHeaderBannerDto, { title: 'Opening', sortOrder: -1 });
    });

    it('rejects a non-boolean isActive', async () => {
      await expectInvalid(CreateHeaderBannerDto, { title: 'Opening', isActive: 'sometimes' });
    });
  });

  describe('UpsertSystemSettingDto', () => {
    it('accepts a key only', async () => {
      await expectValid(UpsertSystemSettingDto, { key: 'routing.threshold' });
    });

    it('rejects a missing key', async () => {
      await expectInvalid(UpsertSystemSettingDto, {});
    });

    it('rejects an array value', async () => {
      await expectInvalid(UpsertSystemSettingDto, { key: 'routing', value: [1, 2] });
    });

    it('treats an unknown isPublic string as true only for truthy aliases', async () => {
      await expectValid(UpsertSystemSettingDto, { key: 'routing', isPublic: 'yes' });
      const instance = makeInstance(UpsertSystemSettingDto, { key: 'routing', isPublic: 'yes' });
      expect(instance.isPublic).toBe(true);
    });

    it('rejects an unrecognized isPublic string', async () => {
      await expectInvalid(UpsertSystemSettingDto, { key: 'routing', isPublic: 'sometimes' });
    });
  });

  describe('StoreSearchQueryDto', () => {
    it('accepts an empty query', async () => {
      await expectValid(StoreSearchQueryDto, {});
    });

    it('rejects limit of zero', async () => {
      await expectInvalid(StoreSearchQueryDto, { limit: 0 });
    });

    it('rejects limit above 50', async () => {
      await expectInvalid(StoreSearchQueryDto, { limit: 51 });
    });

    it('ignores a non-numeric limit and falls back to the default', async () => {
      await expectValid(StoreSearchQueryDto, { limit: 'many' });
      const instance = makeInstance(StoreSearchQueryDto, { limit: 'many' });
      expect(instance.limit).toBeUndefined();
    });

    it('rejects a negative page', async () => {
      await expectInvalid(StoreSearchQueryDto, { page: -1 });
    });

    it('accepts a bounded limit', async () => {
      await expectValid(StoreSearchQueryDto, { query: 'coffee', page: 2, limit: 50 });
    });
  });

  describe('BuildRouteQueryDto', () => {
    it('accepts fromNodeId and toNodeId', async () => {
      await expectValid(BuildRouteQueryDto, { fromNodeId: 'n1', toNodeId: 'n2' });
    });

    it('rejects a missing toNodeId', async () => {
      await expectInvalid(BuildRouteQueryDto, { fromNodeId: 'n1' });
    });

    it('rejects an empty fromNodeId', async () => {
      await expectInvalid(BuildRouteQueryDto, { fromNodeId: '', toNodeId: 'n2' });
    });

    it('rejects a non-string fromNodeId', async () => {
      await expectInvalid(BuildRouteQueryDto, { fromNodeId: 1, toNodeId: 'n2' });
    });

    it('treats a malformed emergencyMode string as false', async () => {
      await expectValid(BuildRouteQueryDto, {
        fromNodeId: 'n1',
        toNodeId: 'n2',
        emergencyMode: 'maybe',
      });
      const instance = makeInstance(BuildRouteQueryDto, {
        fromNodeId: 'n1',
        toNodeId: 'n2',
        emergencyMode: 'maybe',
      });
      expect(instance.emergencyMode).toBe(false);
    });
  });

  describe('BuildRouteToStoreQueryDto', () => {
    it('accepts fromNodeId alone and lets the service reject it', async () => {
      await expectValid(BuildRouteToStoreQueryDto, { fromNodeId: 'n1' });
    });

    it('rejects a non-string storeSlug', async () => {
      await expectInvalid(BuildRouteToStoreQueryDto, { fromNodeId: 'n1', storeSlug: 5 });
    });

    it('trims the storeSlug', async () => {
      const instance = makeInstance(BuildRouteToStoreQueryDto, {
        fromNodeId: 'n1',
        storeSlug: '  sportmaster  ',
      });
      expect(instance.storeSlug).toBe('sportmaster');
    });
  });
});