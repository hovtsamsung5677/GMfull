import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileAssetKind, Prisma } from '../../generated/prisma/client';
import { slugify } from '../../common/utils/slugify.util';
import { stripHtmlTags } from '../../common/utils/sanitize.util';
import { PrismaService } from '../../database/prisma.service';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { PromotionAdminResponseDto } from './dto/promotion-admin-response.dto';
import { PromotionQueryDto } from './dto/promotion-query.dto';
import { PublicPromotionQueryDto } from './dto/public-promotion-query.dto';
import { PublicPromotionResponseDto } from './dto/public-promotion-response.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import {
  hasConsistentPublicPromotionTenant,
  publicPromotionSelect,
  toPublicPromotionResponse,
} from './promotion-public.projection';

const promotionAdminInclude = {
  tenant: {
    select: {
      id: true,
      name: true,
      isActive: true,
    },
  },
  store: {
    select: {
      id: true,
      name: true,
      slug: true,
      tenantId: true,
      isActive: true,
      isVisible: true,
    },
  },
  imageAsset: {
    select: {
      id: true,
      filename: true,
      originalName: true,
      url: true,
      mimeType: true,
      kind: true,
      isActive: true,
    },
  },
  createdBy: {
    select: {
      id: true,
      email: true,
      name: true,
    },
  },
  updatedBy: {
    select: {
      id: true,
      email: true,
      name: true,
    },
  },
} satisfies Prisma.PromotionInclude;

interface PromotionReferenceInput {
  storeId: string | null;
  tenantId: string | null;
  imageAssetId: string | null;
  isActive: boolean;
  deriveTenantFromStore: boolean;
  isSuperAdmin: boolean;
  tenantIdExplicit: boolean;
}

@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findPublic(query: PublicPromotionQueryDto): Promise<PublicPromotionResponseDto[]> {
    const now = new Date();
    const promotions = await this.prisma.promotion.findMany({
      where: this.buildPublicWhere(now, query.storeId),
      select: publicPromotionSelect,
      orderBy: [{ sortOrder: 'asc' }, { startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
      ...this.getPagination(query),
    });

    return promotions.filter(hasConsistentPublicPromotionTenant).map(toPublicPromotionResponse);
  }

  async findPublicOne(slug: string): Promise<PublicPromotionResponseDto> {
    const promotion = await this.prisma.promotion.findFirst({
      where: {
        ...this.buildPublicWhere(new Date()),
        slug,
      },
      select: publicPromotionSelect,
    });

    if (!promotion || !hasConsistentPublicPromotionTenant(promotion)) {
      throw new NotFoundException('Promotion not found');
    }

    return toPublicPromotionResponse(promotion);
  }

  async findAll(query: PromotionQueryDto): Promise<PromotionAdminResponseDto[]> {
    return this.prisma.promotion.findMany({
      where: this.buildWhere(query),
      include: promotionAdminInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
      ...this.getPagination(query),
    });
  }

  async findOne(id: string): Promise<PromotionAdminResponseDto> {
    const promotion = await this.prisma.promotion.findFirst({
      where: { id },
      include: promotionAdminInclude,
    });

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return promotion;
  }

  async create(
    dto: CreatePromotionDto,
    userId: string,
    isSuperAdmin: boolean,
  ): Promise<PromotionAdminResponseDto> {
    const sanitizedDto = this.sanitizePromotionDto(dto);
    const slug = slugify(sanitizedDto.slug!);
    await this.ensureSlugAvailable(slug);

    const startsAt = this.parseDate(sanitizedDto.startsAt);
    const endsAt = this.parseDate(sanitizedDto.endsAt);
    this.ensureValidDateRange(startsAt, endsAt);
    if ((sanitizedDto.isActive ?? true) && (!startsAt || !endsAt)) {
      throw new BadRequestException('Active promotion requires startsAt and endsAt');
    }

    const storeId = sanitizedDto.storeId ?? null;
    const tenantId = await this.ensureReferencesValid({
      storeId,
      tenantId: sanitizedDto.tenantId ?? null,
      imageAssetId: sanitizedDto.imageAssetId ?? null,
      isActive: sanitizedDto.isActive ?? true,
      deriveTenantFromStore:
        storeId !== null && (sanitizedDto.tenantId === undefined || sanitizedDto.tenantId === null),
      isSuperAdmin,
      tenantIdExplicit: sanitizedDto.tenantId !== undefined,
    });

    try {
      return await this.prisma.promotion.create({
        data: {
          title: sanitizedDto.title!,
          slug,
          description: sanitizedDto.description,
          terms: sanitizedDto.terms,
          buttonText: sanitizedDto.buttonText,
          buttonUrl: sanitizedDto.buttonUrl,
          tenantId,
          storeId,
          imageAssetId: sanitizedDto.imageAssetId ?? null,
          startsAt,
          endsAt,
          isActive: sanitizedDto.isActive ?? true,
          sortOrder: sanitizedDto.sortOrder ?? 0,
          metadata:
            sanitizedDto.metadata === null
              ? Prisma.DbNull
              : (sanitizedDto.metadata as Prisma.InputJsonValue | undefined),
          createdById: userId,
          updatedById: userId,
        },
        include: promotionAdminInclude,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(
    id: string,
    dto: UpdatePromotionDto,
    userId: string,
    isSuperAdmin: boolean,
  ): Promise<PromotionAdminResponseDto> {
    const existing = await this.findExisting(id);
    const sanitizedDto = this.sanitizePromotionDto(dto);
    const slug = sanitizedDto.slug === undefined ? undefined : slugify(sanitizedDto.slug);

    if (slug !== undefined) {
      await this.ensureSlugAvailable(slug, id);
    }

    const startsAt = sanitizedDto.startsAt === undefined ? existing.startsAt : this.parseDate(sanitizedDto.startsAt);
    const endsAt = sanitizedDto.endsAt === undefined ? existing.endsAt : this.parseDate(sanitizedDto.endsAt);
    this.ensureValidDateRange(startsAt, endsAt);
    const isActive = sanitizedDto.isActive ?? existing.isActive;
    if (isActive && (!startsAt || !endsAt)) {
      throw new BadRequestException('Active promotion requires startsAt and endsAt');
    }
    const restore = existing.deletedAt !== null && isActive === true;

    const storeId = sanitizedDto.storeId === undefined ? existing.storeId : sanitizedDto.storeId;
    const requestedTenantId = sanitizedDto.tenantId === undefined ? existing.tenantId : sanitizedDto.tenantId;
    const imageAssetId = sanitizedDto.imageAssetId === undefined ? existing.imageAssetId : sanitizedDto.imageAssetId;

    const tenantId = await this.ensureReferencesValid({
      storeId,
      tenantId: requestedTenantId,
      imageAssetId,
      isActive,
      isSuperAdmin,
      tenantIdExplicit: sanitizedDto.tenantId !== undefined,
      deriveTenantFromStore:
        storeId !== null &&
        (sanitizedDto.storeId !== undefined || sanitizedDto.tenantId === null),
    });

    try {
      return await this.prisma.promotion.update({
        where: { id },
        data: {
          title: sanitizedDto.title,
          slug,
          description: sanitizedDto.description,
          terms: sanitizedDto.terms,
          buttonText: sanitizedDto.buttonText,
          buttonUrl: sanitizedDto.buttonUrl,
          tenantId,
          storeId,
          imageAssetId,
          startsAt,
          endsAt,
          isActive: sanitizedDto.isActive,
          ...(restore ? { deletedAt: null } : {}),
          sortOrder: sanitizedDto.sortOrder,
          metadata:
            sanitizedDto.metadata === null
              ? Prisma.DbNull
              : (sanitizedDto.metadata as Prisma.InputJsonValue | undefined),
          updatedById: userId,
        },
        include: promotionAdminInclude,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(id: string, userId: string): Promise<PromotionAdminResponseDto> {
    const result = await this.prisma.promotion.updateMany({
      where: { id, deletedAt: null },
      data: {
        deletedAt: new Date(),
        isActive: false,
        updatedById: userId,
      },
    });

    if (result.count === 0) {
      throw new NotFoundException('Promotion not found');
    }

    const promotion = await this.prisma.promotion.findUnique({
      where: { id },
      include: promotionAdminInclude,
    });

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return promotion;
  }

  private buildWhere(query: PromotionQueryDto): Prisma.PromotionWhereInput {
    const search = query.search?.trim();

    return {
      storeId: query.storeId,
      tenantId: query.tenantId,
      isActive: query.isActive,
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' as const } },
              { slug: { contains: search, mode: 'insensitive' as const } },
              {
                description: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };
  }

  private buildPublicWhere(now: Date, storeId?: string): Prisma.PromotionWhereInput {
    return {
      isActive: true,
      deletedAt: null,
      storeId: storeId ?? { not: null },
      tenantId: { not: null },
      store: {
        is: {
          isActive: true,
          isVisible: true,
        },
      },
      tenant: {
        is: {
          isActive: true,
        },
      },
      AND: [
        {
          OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        },
        {
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
      ],
    };
  }

  private getPagination(query: { page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    return {
      skip: (page - 1) * limit,
      take: limit,
    };
  }

  private async findExisting(id: string) {
    const promotion = await this.prisma.promotion.findFirst({
      where: { id },
    });

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return promotion;
  }

  private async ensureSlugAvailable(slug: string, currentId?: string): Promise<void> {
    const conflict = await this.prisma.promotion.findFirst({
      where: {
        slug,
        deletedAt: null,
        ...(currentId ? { id: { not: currentId } } : {}),
      },
      select: { id: true },
    });

    if (conflict) {
      throw new ConflictException('Promotion slug already exists');
    }
  }

  private async ensureReferencesValid(input: PromotionReferenceInput): Promise<string | null> {
    let tenantId = input.tenantId;

    if (!input.isSuperAdmin && input.tenantIdExplicit && input.tenantId !== null) {
      throw new BadRequestException(
        'Non-admin users cannot specify tenantId; it is derived from the store',
      );
    }

    if (input.isActive && input.storeId === null) {
      throw new BadRequestException('Active promotion requires storeId');
    }

    if (input.storeId !== null) {
      const store = await this.prisma.store.findUnique({
        where: { id: input.storeId },
        select: {
          id: true,
          tenantId: true,
          isActive: true,
          isVisible: true,
        },
      });

      if (!store) {
        throw new NotFoundException('Store not found');
      }

      if (input.deriveTenantFromStore) {
        tenantId = store.tenantId;
      } else if (tenantId !== store.tenantId) {
        throw new BadRequestException('tenantId must match the tenantId of the selected store');
      }

      if (input.isActive && (!store.isActive || !store.isVisible)) {
        throw new BadRequestException('Active promotion requires an active and visible store');
      }
    }

    if (input.isActive && tenantId === null) {
      throw new BadRequestException('Active promotion requires tenantId');
    }

    if (tenantId !== null) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, isActive: true },
      });

      if (!tenant) {
        throw new NotFoundException('Tenant not found');
      }

      if (input.isActive && !tenant.isActive) {
        throw new BadRequestException('Active promotion requires an active tenant');
      }
    }

    if (input.imageAssetId !== null) {
      const asset = await this.prisma.fileAsset.findUnique({
        where: { id: input.imageAssetId },
        select: { id: true, isActive: true, kind: true },
      });

      if (!asset) {
        throw new NotFoundException('Image asset not found');
      }

      if (!asset.isActive) {
        throw new BadRequestException('Image asset must be active');
      }

      if (asset.kind !== FileAssetKind.IMAGE) {
        throw new BadRequestException('Image asset must have kind IMAGE');
      }
    }

    return tenantId;
  }

  private parseDate(value: string | null | undefined) {
    if (value === undefined || value === null) {
      return value;
    }

    // Normalize naive local datetimes (no timezone offset) to UTC so the
    // stored value and the visibility comparison against server UTC `now`
    // are always consistent regardless of client timezone.
    const hasTimezone = /([zZ])$|([+-]\d{2}:\d{2})$/.test(value.trim());
    const normalized = hasTimezone ? value : `${value.trim()}Z`;

    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid date value');
    }

    return date;
  }

  private ensureValidDateRange(
    startsAt: Date | null | undefined,
    endsAt: Date | null | undefined,
  ): void {
    if (startsAt && endsAt && startsAt.getTime() >= endsAt.getTime()) {
      throw new BadRequestException('startsAt must be earlier than endsAt');
    }
  }

  private sanitizePromotionDto(
    dto: CreatePromotionDto | UpdatePromotionDto,
  ): CreatePromotionDto | UpdatePromotionDto {
    const sanitized = { ...dto };
    const stringFields: (keyof typeof sanitized)[] = [
      'title',
      'slug',
      'description',
      'terms',
      'buttonText',
      'buttonUrl',
    ];
    const record = sanitized as Record<string, unknown>;
    for (const field of stringFields) {
      const value = record[field];
      if (typeof value === 'string') {
        record[field] = stripHtmlTags(value);
      }
    }
    return sanitized;
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new ConflictException('Promotion slug already exists');
      }

      if (error.code === 'P2003') {
        throw new BadRequestException('A referenced promotion entity no longer exists');
      }

      if (error.code === 'P2004') {
        throw new BadRequestException('Invalid promotion date range');
      }
    }

    throw error;
  }
}
