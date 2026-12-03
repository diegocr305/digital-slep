# syntax=docker/dockerfile:1
# Imagen de la API SLEP Digital. Contexto de build: raíz del repositorio.
#   docker build -f apps/api/Dockerfile --target runtime  -t slep-digital-api .
#   docker build -f apps/api/Dockerfile --target migrator -t slep-digital-migrator .

FROM node:24-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# Manifiestos de todos los workspaces: npm ci exige que coincidan con package-lock.json.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS build
RUN npm ci -w @slep/shared -w @slep/api --ignore-scripts
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @slep/shared \
 && cd apps/api && npx prisma generate && npx nest build

# Ejecuta migraciones versionadas (prisma migrate deploy). Usa MIGRATION_DATABASE_URL (rol dueño del esquema).
FROM build AS migrator
WORKDIR /app/apps/api
CMD ["sh", "-c", "DATABASE_URL=\"$MIGRATION_DATABASE_URL\" npx prisma migrate deploy"]

FROM base AS runtime
ENV NODE_ENV=production
RUN npm ci -w @slep/shared -w @slep/api --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/assets apps/api/assets
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--max-old-space-size=512", "dist/main.js"]
