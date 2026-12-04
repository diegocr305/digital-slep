// Extrae el texto de todos los PDF de una carpeta (recursivo) a un .txt junto a cada PDF.
// Omite los PDF que ya tienen .txt. Sirve para leer manuales, resoluciones (REX) y normativa.
//   node pdf2txt.cjs <carpeta>
const fs = require('fs');
const path = require('path');
const pdf = require('pdf-parse');

const dir = process.argv[2];
if (!dir) { console.error('Uso: node pdf2txt.cjs <carpeta>'); process.exit(1); }
const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

(async () => {
  for (const f of walk(dir).filter((f) => f.toLowerCase().endsWith('.pdf'))) {
    const out = f.replace(/\.pdf$/i, '.txt');
    if (fs.existsSync(out)) continue;
    try {
      const d = await pdf(fs.readFileSync(f));
      fs.writeFileSync(out, d.text);
      console.log('ok ', path.basename(f), d.numpages, 'pag');
    } catch (e) {
      console.log('ERR', path.basename(f), e.message);
    }
  }
})();
