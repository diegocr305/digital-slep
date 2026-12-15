/*
 * Service worker de SLEP Digital. Sirve para que el navegador ofrezca instalar la plataforma como app (PWA).
 * NO guarda copias de nada: ni páginas, ni respuestas de la API, ni datos de sesión. Todo se pide siempre al servidor,
 * de modo que nadie ve datos de otra persona ni información vencida. Sin conexión solo muestra un aviso.
 */
const OFFLINE_HTML = '<!doctype html><html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sin conexión · SLEP Digital</title>'
  + '<style>body{font-family:Roboto,Arial,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f5f5f5;color:#1b2a4a;text-align:center;padding:1rem}'
  + 'main{max-width:28rem;background:#fff;border-radius:.5rem;padding:2rem;box-shadow:0 1px 4px rgba(0,0,0,.2)}button{font:inherit;padding:.75rem 1.25rem;border:0;border-radius:.375rem;background:#0f69c4;color:#fff;cursor:pointer}</style></head>'
  + '<body><main><h1>Sin conexión</h1><p>SLEP Digital necesita internet para consultar y para registrar su marca. Revise su conexión e intente de nuevo.</p>'
  + '<button onclick="location.reload()">Reintentar</button></main></body></html>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Solo se interviene en la navegación de páginas, y únicamente si falla la red.
  if (req.mode !== 'navigate') return;
  event.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })));
});
