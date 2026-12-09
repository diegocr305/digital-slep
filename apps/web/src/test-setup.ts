import '@testing-library/jest-dom/vitest';
// ProseMirror (editor de texto) mide el texto con estas funciones, que jsdom no trae.
const noRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () { /* sin rectángulos */ } }) as unknown as DOMRectList;
const zero = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
if (typeof Range !== 'undefined') { Range.prototype.getClientRects ??= noRects; Range.prototype.getBoundingClientRect ??= zero; }
if (typeof Element !== 'undefined') Element.prototype.getClientRects ??= noRects;
if (typeof document !== 'undefined') document.elementFromPoint ??= () => null;