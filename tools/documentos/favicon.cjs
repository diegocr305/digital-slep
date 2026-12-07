// Genera los íconos del sitio a partir del isotipo en vector (apps/web/public/favicon.svg), para que se vean nítidos en todos los tamaños.
//   node favicon.cjs <favicon.svg> <carpeta destino> [logo.png]
//   ej.: node favicon.cjs ../../apps/web/public/favicon.svg ../../apps/web/public ../../apps/web/public/logos/slep-valparaiso.png
// Escribe: favicon.ico (16, 32 y 48 px), favicon-32.png, apple-touch-icon.png (180, fondo blanco),
//          icon-192.png e icon-512.png (fondo blanco, para el manifiesto) e icon-maskable-512.png (con margen de seguridad de Android) y, si se indica el logo, og-image.png (1200x630).
// Si cambia el logo, se edita favicon.svg (colores y polígonos) y se vuelve a ejecutar.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const [src, outDir, logoArg] = process.argv.slice(2);
if (!src || !outDir) { console.error('Uso: node favicon.cjs <favicon.svg> <carpeta destino> [logo.png para og-image]'); process.exit(1); }

(async () => {
  const svg = fs.readFileSync(src, 'utf8');
  /** Ícono cuadrado de `size` px; `pad` es la fracción de margen extra por lado. */
  const icon = async (size, { pad = 0, bg = null } = {}) => {
    const inner = Math.round(size * (1 - 2 * pad));
    // Se rasteriza el SVG directamente al tamaño final (sin reescalar un mapa de bits).
    const img = await loadImage(Buffer.from(svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)));
    const k = createCanvas(size, size);
    const kx = k.getContext('2d');
    if (bg) { kx.fillStyle = bg; kx.fillRect(0, 0, size, size); }
    kx.drawImage(img, (size - inner) / 2, (size - inner) / 2, inner, inner);
    return k.toBuffer('image/png');
  };
  fs.mkdirSync(outDir, { recursive: true });
  const out = (name, buf) => { fs.writeFileSync(path.join(outDir, name), buf); console.log(`${name}: ${buf.length} bytes`); };
  out('favicon-32.png', await icon(32));
  out('apple-touch-icon.png', await icon(180, { pad: 0.08, bg: '#ffffff' }));
  out('icon-192.png', await icon(192, { pad: 0.06, bg: '#ffffff' }));
  out('icon-512.png', await icon(512, { pad: 0.06, bg: '#ffffff' }));
  out('icon-maskable-512.png', await icon(512, { pad: 0.18, bg: '#ffffff' })); // zona segura: círculo del 80 %

  // favicon.ico con PNG embebidos (formato admitido por todos los navegadores actuales).
  const sizes = [16, 32, 48];
  const pngs = await Promise.all(sizes.map((s) => icon(s)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, n) => {
    const e = 6 + 16 * n;
    head.writeUInt8(s, e); head.writeUInt8(s, e + 1); head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(pngs[n].length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += pngs[n].length;
  });
  out('favicon.ico', Buffer.concat([head, ...pngs]));

  // Imagen para vista previa al compartir el enlace (Open Graph, 1200x630): logo completo centrado sobre blanco.
  if (logoArg) {
    const logo = await loadImage(fs.readFileSync(logoArg));
    const k = createCanvas(1200, 630);
    const kx = k.getContext('2d');
    kx.fillStyle = '#ffffff'; kx.fillRect(0, 0, 1200, 630);
    const s = Math.min(900 / logo.width, 300 / logo.height);
    kx.drawImage(logo, (1200 - logo.width * s) / 2, (630 - logo.height * s) / 2 - 30, logo.width * s, logo.height * s);
    kx.fillStyle = '#4a4a4a'; kx.font = '600 38px sans-serif'; kx.textAlign = 'center';
    kx.fillText('SLEP Digital · Plataforma institucional', 600, 520);
    out('og-image.png', k.toBuffer('image/png'));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
