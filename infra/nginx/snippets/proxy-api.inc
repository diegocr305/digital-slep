# Proxy a la API NestJS. La API confía en un solo salto de proxy (trust proxy = 1).
# $api_upstream lo fija cada server (slep_api_prod o slep_api_qa).
proxy_pass http://$api_upstream;
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_set_header Host $host;
# $remote_addr ya es la IP real del cliente (real_ip desde Cloudflare). No se reenvía la cadena del cliente para evitar suplantación.
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-Host $host;
proxy_read_timeout 60s;
proxy_send_timeout 60s;
proxy_buffering on;