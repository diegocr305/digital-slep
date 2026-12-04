// Lista los enlaces (URL) de un PDF con el texto donde aparecen. Útil para descargar los anexos
// y documentos citados en manuales (ClaveÚnica, FirmaGob, Kit Digital).
//   node pdf-links.cjs <archivo.pdf>        salida: página<TAB>texto<TAB>url
const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('Uso: node pdf-links.cjs <archivo.pdf>'); process.exit(1); }

(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = require('path').join(__dirname, 'node_modules/pdfjs-dist/standard_fonts/').replace(/\\/g, '/');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), standardFontDataUrl: fonts }).promise;
  const seen = new Set();
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [annotations, text] = await Promise.all([page.getAnnotations(), page.getTextContent()]);
    for (const a of annotations) {
      if (!a.url || seen.has(a.url)) continue;
      seen.add(a.url);
      const [x1, y1, x2, y2] = a.rect;
      const label = text.items
        .filter((i) => i.transform[4] >= x1 - 2 && i.transform[4] <= x2 + 2 && i.transform[5] >= y1 - 3 && i.transform[5] <= y2 + 3)
        .map((i) => i.str).join(' ').trim();
      console.log(`p${p}\t${label.slice(0, 50)}\t${a.url}`);
    }
  }
})();
