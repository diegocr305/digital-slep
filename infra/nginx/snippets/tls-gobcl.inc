# TLS *.slepvalparaiso.gob.cl: certificado Let's Encrypt (cadena completa). Modo Cloudflare recomendado: Full (strict).
ssl_certificate     /etc/nginx/certs/gobcl.pem;
ssl_certificate_key /etc/nginx/certs/gobcl.key;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:SSL:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
