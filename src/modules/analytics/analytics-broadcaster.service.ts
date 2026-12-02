import { Injectable, Logger } from '@nestjs/common';
import { Server } from 'socket.io';

/**
 * Держит ссылку на socket.io-сервер и рассылает подписчикам namespace `analytics`
 * событие `statsUpdate` после сохранения нового аналитического события.
 * Подписка на сервер происходит в AnalyticsGateway.afterInit.
 */
@Injectable()
export class AnalyticsBroadcasterService {
  private readonly logger = new Logger(AnalyticsBroadcasterService.name);
  private server: Server | null = null;

  setServer(server: Server): void {
    this.server = server;
  }

  /** Уведомляет панель мониторинга о необходимости перезагрузить статистику. */
  emitStatsUpdate(): void {
    if (!this.server) return;
    try {
      this.server.emit('statsUpdate', { at: new Date().toISOString() });
    } catch (error) {
      this.logger.warn(`Не удалось отправить statsUpdate: ${String(error)}`);
    }
  }
}