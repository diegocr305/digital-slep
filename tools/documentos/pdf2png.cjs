// Convierte páginas de un PDF a PNG, para revisar visualmente actas o constancias generadas.
//   node pdf2png.cjs <archivo.pdf> <prefijo-salida> [paginas=1] [ancho=1100]
//   ej.: node pdf2png.cjs acta.pdf revision/acta 1,2 1400   -> revision/acta-1.png, revision/acta-2.png
const fs = require('fs');
const path = require('path');

const [file, prefix, pagesArg = '1', widthArg = '1100'] = process.argv.slice(2);
if (!file || !prefix) { console.error('Uso: node pdf2png.cjs <archivo.pdf> <prefijo-salida> [paginas] [ancho]'); process.exit(1); }

(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = require('@napi-rs/canvas');
  const fonts = path.join(__dirname, 'node_modules/pdfjs-dist/standard_fonts/').replace(/\\/g, '/');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), standardFontDataUrl: fonts }).promise;
  for (const n of pagesArg.split(',').map(Number)) {
    const page = await doc.getPage(n);
    const scale = Number(widthArg) / page.getViewport({ scale: 1 }).width;
    const vp = page.getViewport({ scale });
    const canvas = createCanvas(vp.width, vp.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas }).promise;
    fs.writeFileSync(`${prefix}-${n}.png`, canvas.toBuffer('image/png'));
    console.log(`página ${n} de ${doc.numPages} -> ${prefix}-${n}.png`);
  }
})();
