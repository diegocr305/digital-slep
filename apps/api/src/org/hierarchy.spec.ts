import { ChainNode, ancestors, findCycle, resolveChain } from './hierarchy';

const node = (id: string, managerId: string | null, opts: Partial<ChainNode> = {}): ChainNode => ({
  id, run: `${id}-r`, fullName: id, email: null, active: true, managerId, roles: [], ...opts,
});
const map = (...n: ChainNode[]) => new Map(n.map((x) => [x.id, x]));

describe('jerarquía de derivación', () => {
  // funcionario -> jefe -> subdirector -> director
  const base = () => map(
    node('func', 'jefe'), node('jefe', 'sub', { roles: ['JEFATURA'] }), node('sub', 'dir', { roles: ['SUBDIRECTOR'] }), node('dir', null),
  );

  it('jefatura directa y subdirección', () => {
    const c = resolveChain('func', base());
    expect(c.manager?.id).toBe('jefe');
    expect(c.subdirector?.id).toBe('sub');
  });

  it('la jefatura que reporta directo al subdirector: el subdirector es jefatura y subdirección', () => {
    const c = resolveChain('jefe', base());
    expect(c.manager?.id).toBe('sub');
    expect(c.subdirector?.id).toBe('sub');
  });

  it('si la jefatura está inactiva, deriva a la siguiente activa', () => {
    const m = base();
    m.set('jefe', { ...m.get('jefe')!, active: false });
    expect(resolveChain('func', m).manager?.id).toBe('sub');
  });

  it('sin jefatura ni subdirección: null (el flujo debe avisar al administrador)', () => {
    expect(resolveChain('dir', base())).toEqual({ manager: null, subdirector: null, responsible: null });
  });

  it('no se queda en un ciclo de datos corruptos', () => {
    const m = map(node('a', 'b'), node('b', 'a'));
    expect(ancestors('a', m).map((n) => n.id)).toEqual(['b']);
  });

  it('detecta ciclos al cargar jefaturas', () => {
    expect(findCycle(new Map([['1', '2'], ['2', '3'], ['3', null]]))).toBeNull();
    expect(findCycle(new Map([['1', '2'], ['2', '3'], ['3', '1']]))).not.toBeNull();
  });

  it('responsable del centro de responsabilidad: subdirector o director ejecutivo', () => {
    const c = resolveChain('func', base());
    expect(c.responsible?.id).toBe('sub');
    // un área que depende directamente de Dirección responde ante el Director Ejecutivo
    const m = map(node('func', 'jefe'), node('jefe', 'dir', { roles: ['JEFATURA'] }), node('dir', null, { roles: ['DIRECTOR_EJECUTIVO'] }));
    expect(resolveChain('func', m).responsible?.id).toBe('dir');
    expect(resolveChain('func', m).subdirector).toBeNull();
  });
});
