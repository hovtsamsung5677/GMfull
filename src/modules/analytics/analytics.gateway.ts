import { Logger } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayInit } from '@nestjs/websockets';
import { Server } from 'socket.io';
import { AnalyticsBroadcasterService } from './analytics-broadcaster.service';

@WebSocketGateway({
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  namespace: 'analytics',
})
export class AnalyticsGateway implements OnGatewayInit {
  private readonly logger = new Logger(AnalyticsGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(private readonly broadcaster: AnalyticsBroadcasterService) {}

  afterInit(server: Server): void {
    this.broadcaster.setServer(server);
    this.logger.log(
      "Analytics gateway initialized; stats updates will be broadcast on event 'statsUpdate'",
    );
  }
}