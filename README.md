# GREEN MALL Backend

Backend API for the GREEN MALL digital navigation, advertising and analytics platform.

## Stack

- Node.js
- NestJS
- TypeScript
- REST API
- Swagger/OpenAPI
- class-validator
- class-transformer

Prisma and PostgreSQL are intentionally not connected at this stage.

## Installation

```bash
npm install
```

## PostgreSQL

Start PostgreSQL with Docker Compose:

```bash
docker compose up -d postgres
```

The local connection string is configured in `.env`:

```text
DATABASE_URL="postgresql://green_mall:green_mall_password@localhost:5433/green_mall?schema=public"
```

## Prisma

Generate Prisma Client:

```bash
npm run prisma:generate
```

Run migrations:

```bash
npm run prisma:migrate
```

Open Prisma Studio:

```bash
npm run prisma:studio
```

Run seed:

```bash
npm run prisma:seed
```

## Run

```bash
npm run start:dev
```

The backend starts on `http://localhost:3000` by default.

## Build

```bash
npm run build
```

## Health Check

```bash
curl http://localhost:3000/api/health
```

Expected response:

```json
{
  "status": "ok"
}
```

## Swagger

Open:

```text
http://localhost:3000/api/docs
```

## Auth

Seed creates a test super administrator:

```text
email: admin@greenmall.local
password: Admin12345!
```

Login endpoint:

```text
POST /api/auth/login
```

Current user endpoint:

```text
GET /api/auth/me
```

Use the returned `accessToken` as a Bearer token in Swagger or API clients.

## Резервное копирование

В админке (раздел «Настройки» → «Резервное копирование», только для `SUPER_ADMIN`) доступны:

- `GET /api/admin/backups/info` — состояние `pg_dump`, папки загрузок, расписания и последнего запуска;
- `PATCH /api/admin/backups/settings` — автоматический режим, время запуска (`HH:mm`), срок хранения в днях;
- `POST /api/admin/backups/run` — сразу создать архив и сохранить его на сервере (`{"kind":"full"|"database"}`);
- `GET /api/admin/backups/stored` — список сохранённых на сервере копий;
- `GET /api/admin/backups/stored/:filename` — скачать сохранённую копию;
- `DELETE /api/admin/backups/stored/:filename` — удалить сохранённую копию;
- `GET /api/admin/backups/database` — разовый SQL-дамп базы без сохранения на сервере (`pg_dump --format=plain`);
- `GET /api/admin/backups/full` — разовый архив `tar.gz` с `database.sql`, `manifest.json` и папкой `uploads/` без сохранения на сервере.

Автоматические копии создаются по расписанию (по умолчанию ежедневно в 03:00 `Europe/Moscow`) и складываются
в `BACKUP_DIR`. Файлы старше `BACKUP_RETENTION_DAYS` удаляются после очередного запуска. Настройки из UI
хранятся в `SystemSetting` (`backups.settings`) и переопределяют переменные окружения.

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `BACKUP_DIR` | `backups` | Каталог для автоматических и ручных сохранённых копий |
| `BACKUP_AUTO_ENABLED` | `true` | Включает планировщик |
| `BACKUP_TIME` | `03:00` | Время ежедневного запуска |
| `BACKUP_TIMEZONE` | `MALL_TIMEZONE` / `Europe/Moscow` | Часовой пояс расписания |
| `BACKUP_RETENTION_DAYS` | `30` | Сколько дней хранить архивы |
| `PG_DUMP_PATH`, `TAR_PATH` | `pg_dump`, `tar` | Пути к утилитам |

В Docker Compose каталог `/app/backups` подключён к volume `green-mall-backups` (production) и к `./backups`
(dev). Для работы на сервере должны быть установлены `pg_dump` версии не ниже сервера PostgreSQL и `tar`;
в Docker-образах backend они устанавливаются автоматически (`postgresql-client-17`).

### Восстановление из архива

```bash
# 1. Распаковать полный архив
mkdir greenmall-restore && tar -xzf greenmall_backup_YYYYMMDD_HHMMSS.tar.gz -C greenmall-restore
# 2. Восстановить базу (предварительно остановить backend)
psql "$DATABASE_URL" -f greenmall-restore/database.sql
# 3. Вернуть загруженные файлы
cp -a greenmall-restore/uploads/. backend/public/uploads/
```

SQL-дамп из «Скачать резервную копию БД» восстанавливается той же командой `psql "$DATABASE_URL" -f файл.sql`.

## Журнал действий администраторов

Все входы (успешные и неуспешные), выходы, изменения через `/api/admin/*` (создание, изменение, удаление,
загрузка файлов, экспорт, резервное копирование), а также отказы в доступе пишутся в таблицу `AuditLog`.
Пароли и токены в журнал не попадают — чувствительные поля маскируются. Записи старше `AUDIT_RETENTION_DAYS`
(по умолчанию 180 дней) автоматически удаляются.

Просмотр доступен ролям `SUPER_ADMIN` и `MALL_ADMIN`: «Настройки» → «Журнал действий» или
`GET /api/admin/audit-logs` с фильтрами `actorEmail`, `action`, `entityType`, `success`, `from`, `to`,
`page`, `limit`.

Часовой пояс для расписания эскалаторов и бэкапов задаётся переменной `MALL_TIMEZONE` (по умолчанию `Europe/Moscow`).
