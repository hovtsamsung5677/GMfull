import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

/**
 * Socket.IO adapter that restricts cross-origin WebSocket connections to the
 * same allow-list as the HTTP CORS configuration.
 *
 * Note: the browser CORS check does not protect WebSockets the way it protects
 * XHR/fetch. Without an explicit origin allow-list (`origin: '*'`), any site
 * could open a socket and subscribe to broadcast events.
 */
export class ConfiguredSocketIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly allowedOrigins: string[] | undefined,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions) {
    const cors =
      this.allowedOrigins && this.allowedOrigins.length > 0
        ? { origin: this.allowedOrigins, methods: ['GET', 'POST'] }
        : undefined;

    return super.createIOServer(port, {
      ...options,
      ...(cors ? { cors } : {}),
    });
  }
}
