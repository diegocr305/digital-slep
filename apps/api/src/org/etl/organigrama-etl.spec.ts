import { planOrganigrama, unitFromCode } from './organigrama-etl';
import { HEAD, R, line, run, sampleFuncionarios, sampleRutas } from './organigrama-etl.fixtures';

describe('ETL del organigrama (planificador)', () => {
  const plan = planOrganigrama({ funcionarios: sampleFuncionarios(), rutas: sampleRutas() });
  const person = (r: string) => plan.people.find((p) => p.run === r)!;

  it('lee personas, normaliza y no marca errores', () => {
    expect(plan.summary).toMatchObject({ people: 8, active: 7, inactive: 1, units: 3, errors: 0 });
    expect(person(R.JEFE)).toMatchObject({ escalafon: 'PROFESIONALES', legalStatus: 'CONTRATA', grade: 8, contractEnd: '2099-12-31', externalRrhhId: 10, externalSimpleId: 20 });
    expect(person(R.FUNC).extraPositions).toEqual(['ENCARGADA DE PRESUPUESTO']);
  });

  it('una sola raíz: el Jefe de Gabinete depende del Director Ejecutivo', () => {
    expect(person(R.GAB).managerRun).toBe(R.DIR);
    expect(plan.summary.roots).toBe(1);
    expect(plan.findings.some((f) => f.code === 'RAIZ_ASIGNADA_A_DIRECTOR')).toBe(true);
  });

  it('roles: responsables de la ruta, jefaturas y funcionarios', () => {
    expect(person(R.DIR).roles).toEqual(expect.arrayContaining(['FUNCIONARIO', 'JEFATURA', 'DIRECTOR_EJECUTIVO']));
    expect(person(R.SUBA).roles).toEqual(expect.arrayContaining(['SUBDIRECTOR', 'JEFATURA']));
    expect(person(R.INFRA).roles).toContain('SUBDIRECTOR'); // área aislada: su responsable es la aprobadora de la ruta
    expect(person(R.JEFE).roles).toEqual(['FUNCIONARIO', 'JEFATURA']);
    expect(person(R.FUNC).roles).toEqual(['FUNCIONARIO']);
    expect(plan.findings.some((f) => f.code === 'ROL_GDP_PENDIENTE')).toBe(true);
  });

  it('unidades con nombre oficial, jerarquía bajo Dirección y responsable de la ruta', () => {
    const infra = plan.units.find((u) => u.code === 'subdireccion_infraestructura_mantenimiento')!;
    expect(infra).toMatchObject({ name: 'Infraestructura y Mantenimiento', kind: 'AREA', parentCode: 'direccion', responsibleRun: R.INFRA });
    expect(plan.units.find((u) => u.code === 'direccion')).toMatchObject({ name: 'Dirección Ejecutiva', parentCode: null, responsibleRun: R.DIR });
    expect(unitFromCode('unidad_nueva_de_prueba')).toEqual({ name: 'Unidad Nueva de Prueba', kind: 'UNIDAD' });
  });

  it('el RUN del archivo se enmascara en el informe y se marca el aprobador quien encabeza su unidad', () => {
    expect(JSON.stringify(plan.findings)).not.toContain(R.DIR);
    expect(person(R.INFRA).isHead).toBe(true);
    expect(person(R.INFRA2).isHead).toBe(false);
  });

  it('errores: RUN inválido, duplicado, jefatura propia y ciclo', () => {
    const csv = [HEAD,
      line({ rut: '11111111-2', nombre: 'Malo Uno', cargo: 'X', unidad: 'direccion' }),
      line({ rut: R.DIR, nombre: 'Primero Uno', cargo: 'DIRECTOR EJECUTIVO', unidad: 'direccion' }),
      line({ rut: R.DIR, nombre: 'Repetido Uno', cargo: 'X', unidad: 'direccion' }),
      line({ rut: R.SUBA, nombre: 'Ciclo A', cargo: 'X', unidad: 'direccion', jefe: R.JEFE }),
      line({ rut: R.JEFE, nombre: 'Ciclo B', cargo: 'X', unidad: 'direccion', jefe: R.SUBA }),
      line({ rut: R.FUNC, nombre: 'Propio Uno', cargo: 'X', unidad: 'direccion', jefe: R.FUNC }),
    ].join('\n');
    const p = planOrganigrama({ funcionarios: csv });
    const codes = p.findings.filter((f) => f.severity === 'error').map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['RUN_INVALIDO', 'RUN_DUPLICADO', 'JEFATURA_PROPIA', 'CICLO_DE_JEFATURAS']));
    expect(p.people.find((x) => x.run === R.FUNC)!.managerRun).not.toBe(R.FUNC); // ya no es su propia jefatura
    expect(p.people).toHaveLength(4); // 6 líneas menos el RUN inválido y el repetido
  });

  it('contrasta jefaturas con area_usuarios y avisa de las diferencias', () => {
    const area = ['id,rut,rut_jefatura', `1,${R.FUNC},${R.SUBA}`, `2,${R.JEFE},${R.SUBA}`, `3,${run(60000099)},${R.SUBA}`].join('\n');
    const p = planOrganigrama({ funcionarios: sampleFuncionarios(), areaUsuarios: area, rutas: sampleRutas() });
    const f = (c: string) => p.findings.find((x) => x.code === c)?.message ?? '';
    expect(f('JEFATURA_DISTINTA_ENTRE_ARCHIVOS')).toMatch(/^1 /); // solo FUNC difiere
    expect(f('EN_AREA_USUARIOS_SIN_FICHA')).toMatch(/^1 /);
    expect(f('SIN_FILA_EN_AREA_USUARIOS')).toMatch(/^5 /);
  });

  it('exige las columnas mínimas', () => {
    expect(() => planOrganigrama({ funcionarios: 'nombre,cargo\nx,y' })).toThrow(/rut/);
  });
});
