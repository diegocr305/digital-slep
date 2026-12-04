// Redimensiona imágenes (logos) manteniendo la proporción, para incrustarlas livianas en PDF o en la web.
//   node resize.cjs <origen> <destino.png> <ancho> [<origen2> <destino2.png> <ancho2> ...]
//   ej.: node resize.cjs logo-original.png apps/api/assets/logo.png 400
const fs = require('fs');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 3 !== 0) { console.error('Uso: node resize.cjs <origen> <destino.png> <ancho> [...]'); process.exit(1); }

(async () => {
  for (let i = 0; i < args.length; i += 3) {
    const [src, dst, w] = [args[i], args[i + 1], Number(args[i + 2])];
    const img = await loadImage(fs.readFileSync(src));
    const h = Math.round((img.height * w) / img.width);
    const canvas = createCanvas(w, h);
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    fs.writeFileSync(dst, canvas.toBuffer('image/png'));
    console.log(dst, `${w}x${h}`, fs.statSync(dst).size, 'bytes');
  }
})();
