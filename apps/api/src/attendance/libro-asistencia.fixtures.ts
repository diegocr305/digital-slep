import { computeRunDv } from '@slep/shared';

/** Arma una línea de funcionario con la misma estructura del archivo C-AUSEN (datos ficticios). */
export type D = [day: string, entry?: string, exit?: string, permit?: string, owed?: string];
export function employeeLine(code: number, runNum: number, name: string, dept: string, days: D[]) {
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
export const book = (lines: string[]) =>
  ['"LIBRO DE ASISTENCIA ",\r,"Correspondiente al periodo de 01/10/2026  hasta 31/10/2026  Todos",', ...lines].join('\n') + '\n';

