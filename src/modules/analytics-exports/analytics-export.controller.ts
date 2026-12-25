import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Response } from 'express';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  AdAnalyticsBreakdownItemResponseDto,
  AdAnalyticsBreakdownResponseDto,
} from '../analytics/dto/ad-analytics-response.dto';
import {
  AnalyticsExportFormat,
  AnalyticsExportNavigationQueryDto,
  AnalyticsExportNavigationReportsQueryDto,
  AnalyticsExportAdsBreakdownQueryDto,
  ExportFormat,
} from './dto/analytics-export-query.dto';
import { AnalyticsExportService } from './analytics-export.service';
import { AdAnalyticsService } from '../analytics/ad-analytics.service';
import { NavigationAnalyticsService } from '../analytics/navigation-analytics.service';

const EXPORT_READ_ROLES = ['SUPER_ADMIN', 'MALL_ADMIN', 'ANALYTICS_VIEWER'];

@ApiTags('admin/analytics/export')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'JWT access token is missing or invalid.',
})
@ApiForbiddenResponse({
  description: 'Allowed roles: SUPER_ADMIN, MALL_ADMIN and ANALYTICS_VIEWER.',
})
@Controller('admin/analytics/export')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...EXPORT_READ_ROLES)
export class AnalyticsExportController {
  constructor(
    private readonly navigationAnalytics: NavigationAnalyticsService,
    private readonly adAnalytics: AdAnalyticsService,
    private readonly exportService: AnalyticsExportService,
  ) {}

  @Get('navigation/daily')
  @ApiOperation({
    summary: 'Export daily navigation activity series',
    description:
      'Exports the daily navigation report to CSV or XLSX. Accepts the same filters as the JSON daily report.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationQueryDto })
  async exportDaily(
    @Query() query: AnalyticsExportNavigationQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getDaily(query);
    const rows = report.items.map(item => ({
      date: item.date,
      panelClicks: item.panelClicks,
      routesBuilt: item.routesBuilt,
      qrScans: item.qrScans,
      sessions: item.sessions,
    }));

    await this.send(
      res,
      rows,
      [
        { key: 'date', header: 'Дата' },
        { key: 'panelClicks', header: 'Нажатия на панелях' },
        { key: 'routesBuilt', header: 'Построено маршрутов' },
        { key: 'qrScans', header: 'QR-сканы' },
        { key: 'sessions', header: 'Сессии' },
      ],
      'активность-по-дням',
      query.format,
    );
  }

  @Get('navigation/hourly')
  @ApiOperation({
    summary: 'Export hourly navigation activity series',
    description:
      'Exports the hourly navigation report to CSV or XLSX. Accepts the same filters as the JSON hourly report.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationQueryDto })
  async exportHourly(
    @Query() query: AnalyticsExportNavigationQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getHourly(query);
    const rows = report.items.map(item => ({
      hour: item.hour,
      events: item.events,
    }));

    await this.send(
      res,
      rows,
      [
        { key: 'hour', header: 'Час' },
        { key: 'events', header: 'События' },
      ],
      'активность-по-времени-суток',
      query.format,
    );
  }

  @Get('navigation/routes-by-store')
  @ApiOperation({
    summary: 'Export routes built grouped by destination store',
    description:
      'Exports the routes-by-store report to CSV or XLSX. Accepts the same filters as the JSON routes-by-store report.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationQueryDto })
  async exportRoutesByStore(
    @Query() query: AnalyticsExportNavigationQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getRoutesByStore(query);
    const rows = report.items.map(item => ({
      storeId: item.storeId,
      storeName: item.store?.name ?? '',
      storeSlug: item.store?.slug ?? '',
      floorNumber: item.store?.floorNumber ?? '',
      routesBuilt: item.routesBuilt,
    }));

    await this.send(
      res,
      rows,
      [
        { key: 'storeId', header: 'ID магазина' },
        { key: 'storeName', header: 'Магазин' },
        { key: 'storeSlug', header: 'Слаг магазина' },
        { key: 'floorNumber', header: 'Этаж' },
        { key: 'routesBuilt', header: 'Построено маршрутов' },
      ],
      'маршруты-до-магазинов',
      query.format,
    );
  }

  @Get('navigation/popular-categories')
  @ApiOperation({
    summary: 'Export popular categories by selection count',
    description: 'Exports the popular categories report to CSV or XLSX.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationQueryDto })
  async exportPopularCategories(
    @Query() query: AnalyticsExportNavigationQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getPopularCategories(query);
    const rows = report.items.map(item => ({
      categoryId: item.categoryId,
      categoryName: item.categoryName ?? '',
      categorySlug: item.categorySlug ?? '',
      categoryIsActive: item.categoryIsActive ?? '',
      selections: item.selections,
    }));

    await this.send(
      res,
      rows,
      [
        { key: 'categoryId', header: 'ID категории' },
        { key: 'categoryName', header: 'Категория' },
        { key: 'categorySlug', header: 'Слаг категории' },
        { key: 'categoryIsActive', header: 'Категория активна' },
        { key: 'selections', header: 'Выборы' },
      ],
      'популярные-категории',
      query.format,
    );
  }

  @Get('navigation/search-queries')
  @ApiOperation({
    summary: 'Export search queries (optionally zero-result only)',
    description:
      'Exports the search queries report to CSV or XLSX. Accepts noResults and limit filters.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationReportsQueryDto })
  async exportSearchQueries(
    @Query() query: AnalyticsExportNavigationReportsQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getSearchQueries(query);
    const rows = report.items.map(item => ({
      query: item.query,
      count: item.count,
      noResults: item.noResults ? 'true' : 'false',
    }));

    await this.send(
      res,
      rows,
      [
        { key: 'query', header: 'Поисковый запрос' },
        { key: 'count', header: 'Количество' },
        { key: 'noResults', header: 'Без результатов' },
      ],
      'поисковые-запросы',
      query.format,
    );
  }

  @Get('navigation/conversion/card-to-route')
  @ApiOperation({
    summary: 'Export card-view to route conversion funnel',
    description: 'Exports the card-to-route conversion funnel as a single-row report.',
  })
  @ApiQuery({ type: AnalyticsExportNavigationQueryDto })
  async exportCardToRouteConversion(
    @Query() query: AnalyticsExportNavigationQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.navigationAnalytics.getCardToRouteConversion(query);
    const rows = [
      {
        cardViews: report.cardViews,
        routesFromCardSessions: report.routesFromCardSessions,
        conversionRate: report.conversionRate,
      },
    ];

    await this.send(
      res,
      rows,
      [
        { key: 'cardViews', header: 'Просмотры карточек' },
        { key: 'routesFromCardSessions', header: 'Маршруты из сессий с карточкой' },
        {
          key: 'conversionRate',
          header: 'Конверсия',
        },
      ],
      'конверсия-карточка-в-маршрут',
      query.format,
    );
  }

  @Get('ads/breakdown')
  @ApiOperation({
    summary: 'Export grouped advertising analytics',
    description: 'Exports the ads breakdown report to CSV or XLSX. Requires a groupBy parameter.',
  })
  @ApiQuery({ type: AnalyticsExportAdsBreakdownQueryDto })
  async exportAdsBreakdown(
    @Query() query: AnalyticsExportAdsBreakdownQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report: AdAnalyticsBreakdownResponseDto = await this.adAnalytics.getBreakdown(query);
    const rows = report.items.map(item => this.toAdBreakdownRow(item));

    await this.send(
      res,
      rows,
      [
        { key: 'entityId', header: 'ID сущности' },
        { key: 'entityName', header: 'Название сущности' },
        { key: 'entityCode', header: 'Код сущности' },
        { key: 'entityPlacement', header: 'Размещение' },
        { key: 'entityCampaignId', header: 'ID кампании' },
        { key: 'impressions', header: 'Показы' },
        { key: 'clicks', header: 'Клики' },
        { key: 'ctr', header: 'CTR' },
      ],
      'реклама-разбивка',
      query.format,
    );
  }

  private toAdBreakdownRow(item: AdAnalyticsBreakdownItemResponseDto): Record<string, unknown> {
    return {
      entityId: item.entityId,
      entityName: item.entity?.name ?? '',
      entityCode: item.entity?.code ?? '',
      entityPlacement: item.entity?.placement ?? '',
      entityCampaignId: item.entity?.campaignId ?? '',
      impressions: item.impressions,
      clicks: item.clicks,
      ctr: item.ctr,
    };
  }

  private async send(
    res: Response,
    rows: Array<Record<string, unknown>>,
    columns: Array<{ key: string; header: string }>,
    baseName: string,
    format: ExportFormat | undefined,
  ): Promise<void> {
    const resolvedFormat: ExportFormat = format ?? AnalyticsExportFormat.CSV;
    const extension = resolvedFormat === AnalyticsExportFormat.XLSX ? 'xlsx' : 'csv';
    const mimeType =
      resolvedFormat === AnalyticsExportFormat.XLSX
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8';

    const buffer = await this.exportService.exportToBuffer(rows, columns, resolvedFormat);

    const fullName = `${baseName}.${extension}`;
    const asciiName = toAsciiFallback(fullName) || `report.${extension}`;

    res.set({
      'Content-Type': mimeType,
      'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fullName)}`,
      'Content-Length': String(buffer.length),
    });
    res.send(buffer);
  }
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

function toAsciiFallback(name: string): string {
  return name.replace(/[А-Яа-яЁё]/g, (char) => TRANSLIT[char.toLowerCase()] ?? '');
}
