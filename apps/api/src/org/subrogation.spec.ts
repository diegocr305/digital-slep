import { ChainNode, ancestors, personLabel, resolveChain } from './hierarchy';
import { AbsenceRow, PersonLite, resolveSubstitutes } from './subrogation';

const person = (id: string, managerId: string | null, active = true): PersonLite => ({ id, managerId, active });
const people = (...p: PersonLite[]) => new Map(p.map((x) => [x.id, x]));
const row = (absentId: string, substituteId: string | null, at = 1): AbsenceRow => ({ absentId, substituteId, createdAt: new Date(at) });

describe('quién reemplaza a quien se ausenta', () => {
  const org = people(person('dir', null), person('sub', 'dir'), person('jefe', 'sub'), person('colega', 'sub'), person('otro', 'dir'));
  it('con subrogante activo, ese', () => {
    expect(resolveSubstitutes([row('jefe', 'colega')], org).get('jefe')).toBe('colega');
  });
  it('sin subrogante, el siguiente nivel de la cadena', () => {
    expect(resolveSubstitutes([row('jefe', null)], org).get('jefe')).toBe('sub');
  });
  it('si el subrogante está inactivo, también sube al siguiente nivel', () => {
    expect(resolveSubstitutes([row('jefe', 'colega')], people(person('dir', null), person('sub', 'dir'), person('jefe', 'sub'), person('colega', 'sub', false))).get('jefe')).toBe('sub');
  });
  it('si el subrogante también está ausente, actúa quien lo reemplaza a él', () => {
    const r = resolveSubstitutes([row('jefe', 'colega'), row('colega', 'otro')], org);
    expect(r.get('jefe')).toBe('otro');
    expect(r.get('colega')).toBe('otro');
  });
  it('si arriba también están ausentes, se salta hasta quien esté; si no queda nadie, null', () => {
    expect(resolveSubstitutes([row('jefe', null), row('sub', null)], org).get('jefe')).toBe('dir');
    expect(resolveSubstitutes([row('jefe', null), row('sub', null), row('dir', null)], org).get('jefe')).toBeNull();
  });
  it('manda la subrogancia más reciente de la misma persona y no se reemplaza a sí misma', () => {
    expect(resolveSubstitutes([row('jefe', 'colega', 1), row('jefe', 'otro', 2)], org).get('jefe')).toBe('otro');
    expect(resolveSubstitutes([row('jefe', 'jefe')], org).get('jefe')).toBe('sub');
  });
  it('los ciclos de ausencias no cuelgan el cálculo', () => {
    const r = resolveSubstitutes([row('jefe', 'colega'), row('colega', 'jefe')], org);
    expect(r.get('jefe')).toBe('sub');
    expect(r.get('colega')).toBe('sub');
  });
});

describe('cadena de aprobación con ausencias', () => {
  const node = (id: string, managerId: string | null, roles: string[] = []): ChainNode => ({ id, run: id, fullName: id.toUpperCase(), email: null, active: true, managerId, roles });
  const byId = new Map([node('dir', null, ['DIRECTOR_EJECUTIVO']), node('sub', 'dir', ['SUBDIRECTOR']), node('jefe', 'sub', ['JEFATURA']), node('colega', 'sub', ['JEFATURA']), node('sol', 'jefe')].map((n) => [n.id, n]));
  it('el subrogante ocupa el lugar y hereda la calidad de subdirección', () => {
    const abs = new Map<string, ChainNode | null>([['sub', byId.get('colega')!]]);
    const c = resolveChain('sol', byId, null, abs);
    expect(c.manager?.id).toBe('jefe');
    expect(c.subdirector).toMatchObject({ id: 'colega', subrogating: { id: 'sub', fullName: 'SUB' } });
    expect(c.responsible?.id).toBe('colega');
  });
  it('sin subrogante se salta a la persona ausente', () => {
    expect(ancestors('sol', byId, new Map([['jefe', null]])).map((n) => n.id)).toEqual(['sub', 'dir']);
  });
  it('quien subroga a su propia jefatura no se aprueba a sí mismo', () => {
    expect(ancestors('sol', byId, new Map([['jefe', byId.get('sol')!]])).map((n) => n.id)).toEqual(['sub', 'dir']);
  });
  it('el nombre indica la subrogancia', () => {
    expect(personLabel({ fullName: 'Ana', subrogating: { fullName: 'Luis' } })).toBe('Ana (subrogante de Luis)');
    expect(personLabel({ fullName: 'Ana' })).toBe('Ana');
  });
});
