# Contenido común de los sitios de producción y QA. Requiere "set $api_upstream ..." y "set $spa_root ..." en el server.
# Cada ambiente sirve su propia copia de la SPA (/srv/spa/prod o /srv/spa/qa, montadas desde el servidor): así QA se actualiza sin tocar producción.
root $spa_root;
include /etc/nginx/snippets/security-headers.inc;

# Archivos ocultos (.env, .git, etc.): nunca.
location ~ /\. {
  deny all;
}

# Flujos de ingreso (ClaveÚnica y Google): límite de solicitudes por IP.
location ~ ^/auth/(claveunica|google)/ {
  limit_req zone=auth burst=10 nodelay;
  include /etc/nginx/snippets/proxy-api.inc;
}

location /auth/ {
  include /etc/nginx/snippets/proxy-api.inc;
}

# Verificación pública de documentos (sin sesión).
location /api/v1/public/ {
  limit_req zone=verify burst=20 nodelay;
  include /etc/nginx/snippets/proxy-api.inc;
}

# Mesa de ayuda: hasta 5 evidencias por mensaje; un video puede pesar hasta 25 MB (la API valida tipo y tamaño de cada archivo).
location ~ ^/api/v1/tickets(/|$) {
  client_max_body_size 60m;
  include /etc/nginx/snippets/proxy-api.inc;
}
# CDC: medios de verificación (informes de 100 a 300 páginas). La API valida tipo y tamaño: hasta 80 MB por archivo (Cloudflare corta sobre 100 MB).
location ~ ^/api/v1/planning/cdc(/|$) {
  client_max_body_size 90m;
  include /etc/nginx/snippets/proxy-api.inc;
}
location /api/ {
  include /etc/nginx/snippets/proxy-api.inc;
}

# Recursos con hash de Vite: caché larga.
location /assets/ {
  include /etc/nginx/snippets/security-headers.inc;
  add_header Cache-Control "public, max-age=31536000, immutable" always;
  try_files $uri =404;
}

# Logos institucionales y recursos oficiales de los botones ClaveÚnica y Google.
location ~ ^/(logos|claveunica|google)/ {
  include /etc/nginx/snippets/security-headers.inc;
  add_header Cache-Control "public, max-age=86400" always;
  try_files $uri =404;
}

# Íconos del sitio y vista previa para compartir: caché de un día.
location ~ ^/(favicon\.(ico|svg)|favicon-32\.png|apple-touch-icon\.png|icon-[a-z0-9-]+\.png|og-image\.png)$ {
  include /etc/nginx/snippets/security-headers.inc;
  add_header Cache-Control "public, max-age=86400" always;
  try_files $uri =404;
}
# Manifiesto de la app instalable (algunas versiones de nginx no traen el tipo en mime.types).
location = /manifest.webmanifest {
  include /etc/nginx/snippets/security-headers.inc;
  default_type application/manifest+json;
  types { }
  add_header Cache-Control "public, max-age=86400" always;
  try_files $uri =404;
}
# robots.txt y sitemap.xml: archivos reales, nunca la SPA.
location ~ ^/(robots\.txt|sitemap\.xml)$ {
  include /etc/nginx/snippets/security-headers.inc;
  add_header Cache-Control "public, max-age=3600" always;
  try_files $uri =404;
}
# SPA: rutas del frontend; index.html sin caché para que cada despliegue se vea de inmediato.
location / {
  include /etc/nginx/snippets/security-headers.inc;
  add_header Cache-Control "no-cache" always;
  try_files $uri /index.html;
}