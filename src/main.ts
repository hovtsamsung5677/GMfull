import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ConfiguredSocketIoAdapter } from './common/adapters/socket-io.adapter';
import { parseCorsOrigins } from './config/configuration';
import { validationExceptionFactory } from './common/validation/validation-error.factory';
import * as express from 'express';
import type { NextFunction, Request, Response } from 'express';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const corsOrigins = parseCorsOrigins(configService.get<string>('CORS_ORIGIN'));

  app.use(
    helmet({
      // CSP is managed by the frontend nginx; Swagger UI relies on inline scripts.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useWebSocketAdapter(new ConfiguredSocketIoAdapter(app, corsOrigins));

  // Публичные JSON-ответы отдаём только после ревалидации по ETag.
  // Express уже добавляет слабый ETag, поэтому неизменённые данные возвращаются
  // как 304 без тела, а любые правки из админки приходят со следующим опросом
  // (раз в 5 секунд), без риска застрять в эвристическом кеше браузера.
  app.use('/api/public', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.setHeader('Cache-Control', 'no-cache');
    }
    next();
  });

  app.use(
    express.static('public', {
      setHeaders: (res, filePath) => {
        // Uploaded files must never be interpreted as active HTML/JS.
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        // Каждая загрузка получает уникальное имя со случайным токеном и
        // никогда не переиспользуется, поэтому файлы можно кешировать в
        // браузере навсегда. Это убирает повторные запросы логотипов и иконок
        // при каждом открытии карты.
        if (/[/\\]uploads[/\\]/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );

  const isProduction = configService.get<string>('NODE_ENV') === 'production';
  if (!isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('GREEN MALL Backend API')
      .setDescription('Backend API for navigation, advertising and analytics.')
      .setVersion('0.1.0')
      .addBearerAuth({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        in: 'header',
        name: 'Authorization',
      })
      .build();
    const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, swaggerDocument);
  }

  const port = Number(configService.get<string>('PORT')) || 3000;
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
