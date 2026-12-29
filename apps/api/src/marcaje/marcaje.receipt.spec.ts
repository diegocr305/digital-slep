import { receiptCode, receiptNotice, receiptVia } from './marcaje.receipt';
const base = { kind: 'ENTRADA', at: new Date('2026-12-23T12:26:36Z'), hash: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12', channel: 'QR', status: 'VALIDA', authMethod: 'claveunica:qa', note: null };
describe('comprobante de marca por correo', () => {
  it('trae la hora, la fecha, el lugar, la vía y el número, sin campos vacíos', () => {
    const n = receiptNotice(base, 'Blanco 937, Valparaíso');
    expect(n.subject).toBe('Comprobante de entrada: 09:26');
    expect(n.title).toBe('Registramos tu entrada');
    expect(n.intro).toEqual(['Tu entrada quedó registrada a las 09:26.']);
    expect(n.items).toEqual(['Fecha: miércoles, 23 de diciembre de 2026', 'Hora (Chile): 09:26', 'Lugar: Blanco 937, Valparaíso', 'Vía: Celular (código QR)', 'N.º de comprobante: C-AB12CD34EF']);
    expect(n.alert).toBeUndefined();
    // ningún texto queda con un dato en blanco
    for (const t of [n.subject, n.title, ...n.intro, ...(n.items ?? [])]) expect(t).not.toMatch(/:\s*$|\s{2,}|a las \.|tu  /);
  });
  it('la salida lo dice, y una marca observada lo avisa con su motivo', () => {
    const n = receiptNotice({ ...base, kind: 'SALIDA', status: 'OBSERVADA', note: 'Observada: marcó desde otro celular.' }, 'Blanco 937');
    expect(n.title).toBe('Registramos tu salida');
    expect(n.alert).toBe('Esta marca quedó observada y Gestión de Personas la revisará. Observada: marcó desde otro celular.');
  });
  it('la vía se entiende para cada forma de marcar', () => {
    expect(receiptVia('QR', 'claveunica:qa')).toBe('Celular (código QR)');
    expect(receiptVia('TABLETA', 'claveunica:production')).toBe('Tableta con ClaveÚnica');
    expect(receiptVia('TABLETA', 'google:workspace')).toBe('Tableta con cuenta institucional');
    expect(receiptVia('TABLETA', 'pin')).toBe('Tableta con RUN y PIN');
  });
  it('el número de comprobante sale de la huella, en mayúsculas', () => {
    expect(receiptCode('abcdef0123456789')).toBe('C-ABCDEF0123');
  });
});
