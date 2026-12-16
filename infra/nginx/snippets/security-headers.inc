# Cabeceras de seguridad. Se incluye en cada location que define add_header (nginx no las hereda).
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header X-Robots-Tag $robots_tag always;
# Cámara y ubicación solo para el propio sitio: escáner del QR de la tableta y geocerca del marcaje. Micrófono y pagos, bloqueados.
add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(self), payment=()" always;
# La SPA no usa scripts ni estilos externos; ClaveÚnica se abre por navegación de nivel superior (no requiere excepciones).
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests" always;
# HSTS: activar SOLO después de verificar HTTPS en todas las variantes del dominio (ver docs/deployment.md).
# add_header Strict-Transport-Security "max-age=31536000" always;
