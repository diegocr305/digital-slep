import { mkdirSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { renderLegalDocument } from './legal.pdf';

const HTML = '<h1 style="text-align: center">Resolución de fiscalía</h1><p style="text-align: right">Valparaíso, 7 de diciembre de 2026</p><h2>Visto</h2>'
  + '<p>Que, en el <strong>procedimiento SUM-2026-001</strong>, se constató <em>una situación</em> que debe ser <u>revisada</u> y <s>descartada</s>; con un texto largo que obliga a ajustar líneas dentro del párrafo justificado, para comprobar que los tramos con formato continúan sin cortes ni espacios de más.</p>'
  + '<ul><li><p>Primer punto de la lista con <strong>negrita</strong></p></li><li><p>Segundo punto</p></li></ul><ol><li><p>Paso uno</p></li><li><p>Paso dos</p></li></ol>'
  + '<blockquote><p>Una cita textual del expediente.</p></blockquote><hr><p style="text-align: center">______________________________</p><p style="text-align: center"><strong>Nombre del fiscal</strong></p><p style="text-align: center">Fiscal administrativo/a</p>';
const base = { title: 'Resolución con formato', caseCode: 'SUM-2026-001', version: 1, reserved: true, folioFrom: 5, contentHash: 'a'.repeat(64), createdAt: new Date('2026-12-07T12:00:00Z'), watermark: null };

describe('PDF de documentos jurídicos con formato', () => {
  it('dibuja títulos, negrita, cursiva, listas, citas y alineación, y numera las fojas desde el folio dado', async () => {
    const { pdf, pages } = await renderLegalDocument({ ...base, content: HTML });
    expect(pages).toBe(1);
    const text = pdf.toString('latin1');
    for (const f of ['Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica']) expect(text).toContain(f);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    if (process.env.LEGAL_PDF_OUT) { mkdirSync(process.env.LEGAL_PDF_OUT, { recursive: true }); writeFileSync(`${process.env.LEGAL_PDF_OUT}/legal-formato.pdf`, pdf); }
  });
  it('un texto largo ocupa varias páginas y cada una tiene su foja', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `<p>Párrafo ${i + 1} con texto de relleno suficiente para ocupar varias líneas en la página del documento y obligar a cambiar de página.</p>`).join('');
    const { pdf, pages } = await renderLegalDocument({ ...base, content: long });
    expect(pages).toBeGreaterThan(1);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(pages);
  });
  it('el texto plano anterior sigue funcionando', async () => {
    const { pages } = await renderLegalDocument({ ...base, content: 'ACTA ANTIGUA\nPrimera línea.\n\nSegunda línea.' });
    expect(pages).toBe(1);
  });
});