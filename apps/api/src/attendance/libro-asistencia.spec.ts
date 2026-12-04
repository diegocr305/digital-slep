import { computeRunDv } from '@slep/shared';
import { decodeBook, detectIncidences, parseAttendanceBook, summarize } from './libro-asistencia';

/** Arma una línea de funcionario con la misma estructura del archivo C-AUSEN (datos ficticios). */
type D = [day: string, entry?: string, exit?: string, permit?: string, owed?: string];
function employeeLine(code: number, runNum: number, name: string, dept: string, days: D[]) {
  const q = (v: string) => `"${v}"`;
  const head = [',,', q('Codigo '), q(String(code)), q(' N.Tarjeta '), q(String(runNum)), q('Nombre  '), q(name), q('R.U.T: '), q(`${runNum}-${computeRunDv(runNum)}`),
    q('Departamento'), q(dept), q('Direccion '), q(dept), q('Seccion '), dept, '\r', '\r',
    ...['Dia ', 'Entrada ', 'Sal.Col ', 'Ent.Col ', 'Salida ', 'N°Dias ', 'Permisos ', 'Desde ', 'Hasta ', 'Atrasos ', '25% ', '50% ', '             '].map(q), '\r'];
  const blocks = days.flatMap(([day, entry = '', exit = '', permit = '', owed = '']) => {
    const dd = day.slice(0, 2);
    const dates = permit && permit !== 'FESTIVO' ? [`${dd}/10/2026`, `${dd}/10/2026`] : ['', ''];
    return [q(day), q(entry), q(''), q(''), q(exit), q(permit ? '1' : ''), q(permit), q(dates[0]), q(dates[1]), q(owed), q(''), q(''), q('             '), '\r'];
  });
  const tail = [q('Días Trabajados:  '), q('3'), q(' '), '\r', q('TOTALES :  '), '\r', q('Asistencia  '), q('3'), q('Inasistencia '), q('01'), q('Horas Atrasos  '), q('')];
  return [...head, ...blocks, ...tail].join(',');
}
const book = (lines: string[]) =>
  ['"LIBRO DE ASISTENCIA ",\r,"Correspondiente al periodo de 01/10/2026  hasta 31/10/2026  Todos",', ...lines].join('\n') + '\n';

const A: D[] = [
  ['01|Jue', '08:00', '17:05'], // completo
  ['02|Vie', '', '', 'FERIADO LEGAL'], // con permiso
  ['03|Sab'], ['04|Dom'], // fin de semana
  ['05|Lun', '08:10', '', '', '09:00'], // falta salida
  ['06|Mar', '', '17:30', '', '09:00'], // falta entrada
  ['07|Mie', '09:30', '14:43', '', '03:47'], // jornada incompleta
  ['08|Jue', '07:33', '16:32', '', '00:01'], // diferencia mínima
  ['09|Vie'], // sin marcas
  ['12|Lun', '', '', 'FESTIVO'], // festivo
];

describe('libro de asistencia (ETL)', () => {
  const text = book([employeeLine(1, 11111111, 'PÉREZ ÑANDÚ JUAN', 'SUBDEPTO GESTION DE PERSONAS Y DO', A), employeeLine(2, 22222222, 'Soto Díaz Ana', 'DIRECCION', [['01|Jue', '08:00', '17:00']])]);

  it('lee período, funcionarios, RUT normalizado, departamento y días', () => {
    const b = parseAttendanceBook(text);
    expect(b).toMatchObject({ periodFrom: '2026-10-01', periodTo: '2026-10-31', warnings: [] });
    expect(b.employees).toHaveLength(2);
    const e = b.employees[0];
    expect(e).toMatchObject({ code: '1', run: `11111111-${computeRunDv(11111111)}`, name: 'PÉREZ ÑANDÚ JUAN', department: 'SUBDEPTO GESTION DE PERSONAS Y DO' });
    expect(e.days).toHaveLength(A.length);
    expect(e.days[1]).toMatchObject({ date: '2026-10-02', weekday: 'Vie', permit: 'FERIADO LEGAL', permitFrom: '2026-10-02' });
    expect(e.days[6]).toMatchObject({ entry: '09:30', exit: '14:43', owedMinutes: 227 });
    expect(e.totals).toEqual({ workedDays: 3, attendance: 3, absence: 1 });
  });

  it('detecta los días a justificar y omite permisos, festivos y fines de semana', () => {
    const e = parseAttendanceBook(text).employees[0];
    expect(detectIncidences(e).map((i) => [i.date.slice(8), i.type])).toEqual([
      ['05', 'SIN_MARCA_SALIDA'], ['06', 'SIN_MARCA_ENTRADA'], ['07', 'JORNADA_INCOMPLETA'], ['08', 'JORNADA_INCOMPLETA'], ['09', 'SIN_MARCAS'],
    ]);
    expect(detectIncidences(e, { toleranceMinutes: 5 }).map((i) => i.date.slice(8))).not.toContain('08');
  });

  it('decodifica Windows-1252 (exportación del sistema) sin dañar tildes', () => {
    const b = parseAttendanceBook(decodeBook(Buffer.from(text, 'latin1')));
    expect(b.employees[0].name).toBe('PÉREZ ÑANDÚ JUAN');
  });

  it('resumen sin datos personales', () => {
    const s = summarize(parseAttendanceBook(text));
    expect(s).toEqual({
      periodFrom: '2026-10-01', periodTo: '2026-10-31', employees: 2, withIncidences: 1, warnings: 0,
      byType: { SIN_MARCAS: 1, SIN_MARCA_ENTRADA: 1, SIN_MARCA_SALIDA: 1, JORNADA_INCOMPLETA: 2 },
    });
    expect(JSON.stringify(s)).not.toMatch(/PÉREZ|11111111/);
  });

  it('advierte RUT inválido y rechaza archivos que no son libro de asistencia', () => {
    const bad = book([employeeLine(3, 33333333, 'Malo', 'X', [['01|Jue', '08:00', '17:00']]).replace(/33333333-\w/, '33333333-0')]);
    const b = parseAttendanceBook(bad);
    expect(b.employees[0].run).toBeNull();
    expect(b.warnings[0]).toMatch(/RUT inválido/);
    expect(() => parseAttendanceBook('run;nombre\n1-9;x')).toThrow(/Libro de Asistencia/);
  });
});
