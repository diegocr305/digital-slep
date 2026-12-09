/**
 * Texto con formato de los documentos: un subconjunto pequeño de HTML (párrafos, títulos, negrita, cursiva, subrayado, tachado, listas,
 * citas, línea divisoria y alineación). Lo produce el editor de la web y lo sanea el servidor antes de guardarlo y de generar el PDF.
 * Los textos anteriores, sin formato, se convierten al abrirlos: cada línea pasa a ser un párrafo.
 */
export type RichAlign = 'left' | 'center' | 'right' | 'justify';
export interface RichRun { text: string; bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean }
export interface RichBlock { kind: 'p' | 'h1' | 'h2' | 'h3' | 'li' | 'quote' | 'hr'; align?: RichAlign; indent: number; bullet?: string; runs: RichRun[] }

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function decodeEntities(s: string) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k === 'amp') return '&';
    if (k === 'lt') return '<';
    if (k === 'gt') return '>';
    if (k === 'quot') return '"';
    if (k === 'apos' || k === '#39') return "'";
    if (k === 'nbsp') return ' ';
    if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
    if (k.startsWith('#')) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
    return m;
  });
}

/** ¿Es un documento con formato (HTML del editor) o un texto plano anterior? */
export const isRich = (content: string) => /^\s*<(p|h[1-3]|ul|ol|blockquote|hr)[\s>/]/i.test(content);

const HEADING = /^[A-ZÁÉÍÓÚÑ0-9 .,:;/()ºN°-]{6,}$/;
/** Texto plano -> párrafos. Los renglones en mayúsculas (títulos del formato antiguo) quedan en negrita. */
export function plainToHtml(text: string) {
  return text.replace(/\r\n/g, '\n').split('\n').map((line) => {
    const t = line.trimEnd();
    if (!t.trim()) return '<p></p>';
    const bold = HEADING.test(t.trim()) && t.trim().length < 80 && !/^_+$/.test(t.trim());
    return bold ? `<p><strong>${escapeHtml(t)}</strong></p>` : `<p>${escapeHtml(t)}</p>`;
  }).join('');
}
/** Contenido listo para el editor y el PDF: HTML saneado, venga con formato o como texto plano. */
export const toRichHtml = (content: string) => (isRich(content) ? sanitizeRich(content) : plainToHtml(content));
/** Texto sin formato, para medir el largo o buscar datos pendientes. */
export const richToText = (html: string) => decodeEntities(html.replace(/<\/(p|h[1-3]|li|blockquote)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trim();

const ALLOWED = new Set(['p', 'h1', 'h2', 'h3', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'br', 'hr', 'blockquote']);
const ALIAS: Record<string, string> = { b: 'strong', i: 'em', strike: 's', del: 's', h4: 'h3', h5: 'h3', h6: 'h3' };
const SKIP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript']);
const VOID = new Set(['br', 'hr']);
const ALIGN = /text-align\s*:\s*(left|center|right|justify)/i;
const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|[^<]+|</g;
interface Tok { kind: 'text' | 'open' | 'close'; tag?: string; align?: RichAlign; text?: string }

/** Parte el HTML en piezas, dejando solo las etiquetas permitidas y la alineación. Todo lo demás (atributos, scripts, estilos) se descarta. */
function tokens(html: string): Tok[] {
  const out: Tok[] = [];
  let skip = 0;
  let skipTag = '';
  for (const m of html.matchAll(TOKEN)) {
    const [whole, slash, rawTag, attrs] = m;
    if (whole.startsWith('<!--')) continue;
    if (rawTag) {
      const lower = rawTag.toLowerCase();
      if (SKIP.has(lower)) {
        if (!slash && !skip) { skip = 1; skipTag = lower; } else if (slash && skip && lower === skipTag) skip = 0;
        continue;
      }
      if (skip) continue;
      const tag = ALIAS[lower] ?? lower;
      if (!ALLOWED.has(tag)) continue;
      if (slash) { if (!VOID.has(tag)) out.push({ kind: 'close', tag }); continue; }
      const align = ALIGN.exec(attrs ?? '')?.[1]?.toLowerCase() as RichAlign | undefined;
      out.push({ kind: 'open', tag, align });
      if (VOID.has(tag)) out.push({ kind: 'close', tag });
      continue;
    }
    if (skip) continue;
    out.push({ kind: 'text', text: whole === '<' ? '&lt;' : whole });
  }
  return out;
}

/** Deja solo el HTML que el editor y el PDF entienden. El texto sigue escapado y el texto suelto queda dentro de un párrafo. */
export function sanitizeRich(html: string): string {
  const BLOCKS = new Set(['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'hr']);
  let out = '';
  const stack: string[] = [];
  let implicit = false;
  const closeImplicit = () => { if (implicit) { while (stack.length) out += `</${stack.pop()}>`; implicit = false; } };
  const openImplicit = () => { if (!stack.length) { out += '<p>'; stack.push('p'); implicit = true; } };
  for (const t of tokens(html)) {
    if (t.kind === 'text') {
      if (!stack.length && !t.text!.trim()) continue;
      const fresh = !stack.length;
      openImplicit();
      out += (fresh ? t.text!.replace(/^\s+/, '') : t.text!).replace(/>/g, '&gt;');
      continue;
    }
    if (t.kind === 'open') {
      if (BLOCKS.has(t.tag!)) closeImplicit(); else if (t.tag !== 'li') openImplicit();
      if (VOID.has(t.tag!)) { out += `<${t.tag}>`; continue; }
      stack.push(t.tag!);
      const style = t.align && ['p', 'h1', 'h2', 'h3', 'li'].includes(t.tag!) ? ` style="text-align: ${t.align}"` : '';
      out += `<${t.tag}${style}>`;
      continue;
    }
    if (VOID.has(t.tag!)) continue;
    const at = stack.lastIndexOf(t.tag!);
    if (at < 0) continue;
    while (stack.length > at) out += `</${stack.pop()}>`;
    if (!stack.length) implicit = false;
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out.trim() ? out : '<p></p>';
}
/** Bloques con sus tramos (negrita, cursiva...) para dibujar el PDF. */
export function richBlocks(html: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  const marks = { bold: 0, italic: 0, underline: 0, strike: 0 };
  const lists: { ordered: boolean; n: number }[] = [];
  const st: { cur: RichBlock | null } = { cur: null };
  const start = (kind: RichBlock['kind'], align?: RichAlign, bullet?: string) => { st.cur = { kind, align, indent: Math.max(0, lists.length), bullet, runs: [] }; return st.cur; };
  const end = () => { if (st.cur) blocks.push(st.cur); st.cur = null; };
  const inItem = () => st.cur?.kind === 'li' || st.cur?.kind === 'quote';
  for (const t of tokens(sanitizeRich(html))) {
    if (t.kind === 'text') {
      const text = decodeEntities(t.text!).replace(/\s+/g, ' ');
      if (!text || (!st.cur && !text.trim())) continue;
      (st.cur ?? start('p')).runs.push({ text, bold: !!marks.bold, italic: !!marks.italic, underline: !!marks.underline, strike: !!marks.strike });
      continue;
    }
    const tag = t.tag!;
    if (t.kind === 'open') {
      if (tag === 'strong') marks.bold++;
      else if (tag === 'em') marks.italic++;
      else if (tag === 'u') marks.underline++;
      else if (tag === 's') marks.strike++;
      else if (tag === 'ul' || tag === 'ol') { end(); lists.push({ ordered: tag === 'ol', n: 0 }); }
      else if (tag === 'li') { end(); const l = lists[lists.length - 1]; if (l) l.n++; start('li', t.align, l?.ordered ? `${l.n}.` : '•'); }
      else if (tag === 'p') { if (inItem()) { if (t.align && st.cur) st.cur.align = t.align; } else { end(); start('p', t.align); } }
      else if (tag === 'h1' || tag === 'h2' || tag === 'h3') { end(); start(tag, t.align); }
      else if (tag === 'blockquote') { end(); start('quote'); }
      else if (tag === 'hr') { end(); blocks.push({ kind: 'hr', indent: 0, runs: [] }); }
      else if (tag === 'br') (st.cur ?? start('p')).runs.push({ text: '\n' });
      continue;
    }
    if (tag === 'strong') marks.bold = Math.max(0, marks.bold - 1);
    else if (tag === 'em') marks.italic = Math.max(0, marks.italic - 1);
    else if (tag === 'u') marks.underline = Math.max(0, marks.underline - 1);
    else if (tag === 's') marks.strike = Math.max(0, marks.strike - 1);
    else if (tag === 'ul' || tag === 'ol') { end(); lists.pop(); }
    else if (tag === 'p') { if (!inItem()) end(); }
    else end();
  }
  end();
  return blocks;
}