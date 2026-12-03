# syntax=docker/dockerfile:1
# Nginx: sirve la SPA compilada y hace de proxy inverso a la API (/api, /auth) bajo un único origen.
#   docker build -f apps/web/Dockerfile -t slep-digital-web .

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w @slep/shared -w @slep/web --ignore-scripts
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @slep/web

FROM nginx:1.28-alpine AS runtime
RUN rm -f /etc/nginx/conf.d/default.conf
COPY infra/nginx/nginx.conf /etc/nginx/nginx.conf
COPY infra/nginx/cloudflare-realip.conf /etc/nginx/cloudflare-realip.conf
COPY infra/nginx/snippets/ /etc/nginx/snippets/
COPY infra/nginx/conf.d/ /etc/nginx/conf.d/
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
# Certificados: se montan en /etc/nginx/certs (solo lectura) desde el servidor; nunca se copian a la imagen.
EXPOSE 80 443
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/nginx-health || exit 1
