import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService as DbService } from '../../database/prisma.service';
import { HeaderBannerQueryDto, HeaderBannerResponseDto } from './dto/header-banner-query.dto';
import { CreateHeaderBannerDto } from './dto/create-header-banner.dto';
import { UpdateHeaderBannerDto } from './dto/update-header-banner.dto';
import { stripHtmlTags } from '../../common/utils/sanitize.util';

const bannerInclude = {
  asset: { select: { id: true, filename: true, url: true, mimeType: true } },
  targetStore: { select: { id: true, name: true, slug: true } },
  createdBy: { select: { id: true, email: true } },
  updatedBy: { select: { id: true, email: true } },
} as const;

type HeaderBannerWithRelations = Prisma.HeaderBannerGetPayload<{
  include: typeof bannerInclude;
}>;

@Injectable()
export class HeaderBannersService {
  constructor(private readonly prisma: DbService) {}

  async findAll(
    query: HeaderBannerQueryDto,
  ): Promise<{ items: HeaderBannerResponseDto[]; total: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.HeaderBannerWhereInput = {};

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.headerBanner.findMany({
        where,
        include: bannerInclude,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.headerBanner.count({ where }),
    ]);

    return {
      items: items.map(this.toResponse),
      total,
    };
  }

  async findOne(id: string): Promise<HeaderBannerResponseDto> {
    const banner = await this.prisma.headerBanner.findFirst({
      where: { id },
      include: bannerInclude,
    });

    if (!banner) {
      throw new NotFoundException('Header banner not found');
    }

    return this.toResponse(banner);
  }

  async create(dto: CreateHeaderBannerDto, userId: string): Promise<HeaderBannerResponseDto> {
    const isActive = dto.isActive ?? true;
    if (isActive && !dto.assetId) {
      throw new BadRequestException('Active header banner requires an image or video');
    }

    await this.ensureStoreExists(dto.targetStoreId);

    const sanitizedDto = this.sanitizeBannerDto(dto);

    try {
      const banner = await this.prisma.headerBanner.create({
        data: {
          title: sanitizedDto.title!.trim(),
          subtitle: sanitizedDto.subtitle?.trim(),
          linkUrl: sanitizedDto.linkUrl?.trim(),
          assetId: sanitizedDto.assetId ?? null,
          targetStoreId: sanitizedDto.targetStoreId ?? null,
          isActive,
          sortOrder: sanitizedDto.sortOrder ?? 0,
          createdById: userId,
          updatedById: userId,
        },
        include: bannerInclude,
      });
      return this.toResponse(banner);
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(
    id: string,
    dto: UpdateHeaderBannerDto,
    userId: string,
  ): Promise<HeaderBannerResponseDto> {
    const existing = await this.prisma.headerBanner.findFirst({
      where: { id },
    });

    if (!existing) {
      throw new NotFoundException('Header banner not found');
    }

    const isActive = dto.isActive ?? existing.isActive;
    const assetId = dto.assetId === undefined ? existing.assetId : dto.assetId;
    if (isActive && !assetId) {
      throw new BadRequestException('Active header banner requires an image or video');
    }

    await this.ensureStoreExists(dto.targetStoreId);

    const sanitizedDto = this.sanitizeBannerDto(dto);
    // Soft-deleted banner is restored only when it is explicitly made active.
    const restore = existing.deletedAt !== null && isActive === true;

    try {
      const banner = await this.prisma.headerBanner.update({
        where: { id },
        data: {
          title: sanitizedDto.title === undefined ? undefined : sanitizedDto.title.trim(),
          subtitle:
            sanitizedDto.subtitle === undefined
              ? undefined
              : sanitizedDto.subtitle === null
                ? null
                : sanitizedDto.subtitle.trim(),
          linkUrl:
            sanitizedDto.linkUrl === undefined
              ? undefined
              : sanitizedDto.linkUrl === null
                ? null
                : sanitizedDto.linkUrl.trim(),
          assetId: sanitizedDto.assetId === undefined ? undefined : (sanitizedDto.assetId ?? null),
          targetStoreId: sanitizedDto.targetStoreId === undefined ? undefined : (sanitizedDto.targetStoreId ?? null),
          isActive: sanitizedDto.isActive,
          sortOrder: sanitizedDto.sortOrder,
          ...(restore ? { deletedAt: null } : {}),
          updatedById: userId,
        },
        include: bannerInclude,
      });
      return this.toResponse(banner);
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(id: string, userId: string): Promise<HeaderBannerResponseDto> {
    const existing = await this.prisma.headerBanner.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Header banner not found');
    }

    const banner = await this.prisma.headerBanner.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
        updatedById: userId,
      },
      include: bannerInclude,
    });

    return this.toResponse(banner);
  }

  async findActivePublic(): Promise<HeaderBannerResponseDto> {
    const banner = await this.prisma.headerBanner.findFirst({
      where: { isActive: true, deletedAt: null },
      include: bannerInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });

    if (!banner) {
      throw new NotFoundException('No active header banner');
    }

    return this.toResponse(banner);
  }

  private async ensureStoreExists(storeId: string | null | undefined): Promise<void> {
    if (storeId === undefined || storeId === null) {
      return;
    }

    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { id: true },
    });

    if (!store) {
      throw new BadRequestException('Target store not found');
    }
  }

  private toResponse(banner: HeaderBannerWithRelations): HeaderBannerResponseDto {
    return {
      id: banner.id,
      title: banner.title,
      subtitle: banner.subtitle,
      linkUrl: banner.linkUrl,
      asset: banner.asset
        ? {
            id: banner.asset.id,
            filename: banner.asset.filename,
            url: banner.asset.url,
            mimeType: banner.asset.mimeType,
          }
        : null,
      targetStore: banner.targetStore
        ? {
            id: banner.targetStore.id,
            name: banner.targetStore.name,
            slug: banner.targetStore.slug,
          }
        : null,
      isActive: banner.isActive,
      sortOrder: banner.sortOrder,
      placement: banner.placement,
      createdAt: banner.createdAt.toISOString(),
      updatedAt: banner.updatedAt.toISOString(),
      deletedAt: banner.deletedAt ? banner.deletedAt.toISOString() : null,
    };
  }

  private sanitizeBannerDto(
    dto: CreateHeaderBannerDto | UpdateHeaderBannerDto,
  ): CreateHeaderBannerDto | UpdateHeaderBannerDto {
    const sanitized = { ...dto };
    const stringFields: (keyof typeof sanitized)[] = ['title', 'subtitle', 'linkUrl'];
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
      if (error.code === 'P2003') {
        throw new BadRequestException('Referenced file asset no longer exists');
      }

      if (error.code === 'P2025') {
        throw new NotFoundException('Header banner not found');
      }
    }

    throw error;
  }
}
