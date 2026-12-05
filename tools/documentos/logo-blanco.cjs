// Genera la versión "para fondo oscuro" de un logo: los píxeles oscuros y sin color (las letras) pasan a blanco;
// los colores del isotipo se conservan. Sirve para el encabezado azul marino.
//   node logo-blanco.cjs <origen.png> <destino.png> [umbral=110]
const fs = require('fs');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const [src, dst, thr = '110'] = process.argv.slice(2);
if (!src || !dst) { console.error('Uso: node logo-blanco.cjs <origen> <destino> [umbral]'); process.exit(1); }

(async () => {
  const img = await loadImage(fs.readFileSync(src));
  const c = createCanvas(img.width, img.height);
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const id = x.getImageData(0, 0, img.width, img.height);
  const d = id.data;
  let changed = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    const dark = Math.max(r, g, b) < Number(thr);
    const gray = Math.max(r, g, b) - Math.min(r, g, b) < 40; // sin color: texto
    if (d[i + 3] > 0 && dark && gray) { d[i] = d[i + 1] = d[i + 2] = 255; changed++; }
    else if (d[i + 3] > 0 && gray && Math.max(r, g, b) < 200) { // bordes suavizados: acercarlos al blanco según su oscuridad
      const k = 1 - Math.max(r, g, b) / 255; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(d[i + 3] * Math.min(1, k * 1.4)); changed++;
    }
  }
  x.putImageData(id, 0, 0);
  fs.writeFileSync(dst, c.toBuffer('image/png'));
  console.log(`${dst}: ${img.width}x${img.height}, ${changed} píxeles pasados a blanco, ${fs.statSync(dst).size} bytes`);
})();
