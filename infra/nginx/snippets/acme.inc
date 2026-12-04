# Validación HTTP-01 de Let's Encrypt. certbot escribe los desafíos en /opt/slep-digital/certbot (montado aquí, solo lectura).
location ^~ /.well-known/acme-challenge/ {
  root /var/www/certbot;
  default_type text/plain;
  try_files $uri =404;
}
