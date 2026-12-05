// Recorta los márgenes vacíos (transparentes o blancos) de un logo y lo reduce a un ancho máximo, manteniendo la proporción.
//   node trim-resize.cjs <origen.png> <destino.png> <ancho> [margen=0]
//   ej.: node trim-resize.cjs "logo grande.png" apps/web/public/logos/slep.png 640
const fs = require('fs');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const [src, dst, widthArg, marginArg = '0'] = process.argv.slice(2);
if (!src || !dst || !widthArg) { console.error('Uso: node trim-resize.cjs <origen> <destino> <ancho> [margen]'); process.exit(1); }

(async () => {
  const img = await loadImage(fs.readFileSync(src));
  const full = createCanvas(img.width, img.height);
  const fx = full.getContext('2d');
  fx.drawImage(img, 0, 0);
  const { data, width, height } = fx.getImageData(0, 0, img.width, img.height);
  const empty = (i) => data[i + 3] < 10 || (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!empty((y * width + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const m = Number(marginArg);
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(width - 1, x1 + m); y1 = Math.min(height - 1, y1 + m);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const w = Math.min(Number(widthArg), cw), h = Math.round((ch * w) / cw);
  const out = createCanvas(w, h);
  out.getContext('2d').drawImage(full, x0, y0, cw, ch, 0, 0, w, h);
  fs.writeFileSync(dst, out.toBuffer('image/png'));
  console.log(`${dst}: recorte ${cw}x${ch} -> ${w}x${h}, ${fs.statSync(dst).size} bytes`);
})();
