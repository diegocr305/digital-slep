/** Respaldos subidos por las personas: tamaño máximo y tipo de archivo, validado por su firma (no por la extensión declarada). */
export const MAX_EVIDENCE = 10 * 1024 * 1024;

export function sniffEvidence(b: Buffer): string | null {
  if (b.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 2).toString('latin1') === 'PK') return 'application/zip'; // docx, xlsx, pptx
  if (b.subarray(0, 4).toString('hex') === 'd0cf11e0') return 'application/msword'; // doc, xls, ppt antiguos
  return null;
}

export const safeName = (n: string) => n.normalize('NFKD').replace(/[^\w.\- ]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'archivo';