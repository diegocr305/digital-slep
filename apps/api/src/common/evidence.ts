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
/** Mesa de ayuda: además de documentos e imágenes, acepta capturas WebP y videos cortos (MP4, MOV, WebM). */
export const MAX_VIDEO = 25 * 1024 * 1024;
export const MAX_TICKET_FILES = 5;
const NOT_VIDEO_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'];
export function sniffTicketEvidence(b: Buffer): string | null {
  const doc = sniffEvidence(b);
  if (doc) return doc;
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(0, 4).toString('hex') === '1a45dfa3') return 'video/webm';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = b.subarray(8, 12).toString('latin1');
    if (NOT_VIDEO_BRANDS.includes(brand.toLowerCase())) return null; // fotos HEIC/AVIF: no son video
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}
/** Tamaño máximo según el tipo: el video puede pesar más que un documento. */
export const maxFor = (type: string) => (type.startsWith('video/') ? MAX_VIDEO : MAX_EVIDENCE);
