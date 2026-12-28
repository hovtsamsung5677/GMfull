FROM node:22-slim AS deps
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./prisma.config.ts
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/root/.npm \
    DATABASE_URL=postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder npm ci

FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
ARG DATABASE_URL=postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder
ENV DATABASE_URL=${DATABASE_URL}
RUN npx prisma generate
RUN npm run build

FROM builder AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN apt-get update -y \
    && apt-get install -y --no-install-recommends openssl ca-certificates curl gnupg tar \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /etc/apt/trusted.gpg.d/pgdg.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/etc/apt/trusted.gpg.d/pgdg.asc] http://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update -y \
    && apt-get install -y --no-install-recommends postgresql-client-17 \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/root/.npm \
    DATABASE_URL=postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder npm ci --omit=dev --ignore-scripts
COPY --from=builder /app/src/generated ./src/generated
COPY --from=builder /app/dist ./dist
RUN rm -rf node_modules/prisma node_modules/@prisma/studio-core node_modules/@prisma/dev \
    node_modules/@prisma/engines node_modules/@prisma/config node_modules/@electric-sql \
    node_modules/effect node_modules/deepmerge-ts node_modules/typescript
RUN mkdir -p /app/public/uploads /app/backups && chown -R node:node /app/public /app/backups
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]