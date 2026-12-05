/** Datos ficticios con la misma estructura de los CSV de GDP, para pruebas. */
import { computeRunDv } from '@slep/shared';

export const run = (n: number) => `${n}-${computeRunDv(n)}`;
export const R = { DIR: run(60000001), GAB: run(60000002), SUBA: run(60000003), JEFE: run(60000004), FUNC: run(60000005), INFRA: run(60000006), INFRA2: run(60000007), BAJA: run(60000008) };

export const HEAD = 'rut,nombres,apellido_paterno,apellido_materno,nombre_completo,correo_electronico,cargo,cargos_adicionales,unidad_codigo,rut_jefatura,activo,escalafon,calidad_juridica,grado,termino_contrato,observaciones,id_funcionario_rrhh,simple_usuario_id';
export const line = (o: { rut: string; nombre: string; cargo: string; unidad: string; jefe?: string; activo?: boolean; extra?: string; esc?: string; cj?: string; grado?: string; correo?: string }) =>
  `${o.rut},Nombre,Apellido,Apellido,"${o.nombre}",${o.correo ?? `${o.nombre.split(' ')[0].toLowerCase()}@slepvalparaiso.cl`},${o.cargo},"${(o.extra ?? '[]').replace(/"/g, '""')}",${o.unidad},${o.jefe ?? ''},${o.activo === false ? 'false' : 'true'},${o.esc ?? 'PROFESIONALES'},${o.cj ?? 'CONTRATA'},${o.grado ?? '8'},2099-12-31,,10,20`;

export function sampleFuncionarios() {
  return [HEAD,
    line({ rut: R.DIR, nombre: 'Director Ejecutivo', cargo: 'DIRECTOR EJECUTIVO SUPLENTE', unidad: 'direccion' }),
    line({ rut: R.GAB, nombre: 'Gabriela Gabinete', cargo: 'JEFE DE GABINETE', unidad: 'direccion' }),
    line({ rut: R.SUBA, nombre: 'Sandra Subdirectora', cargo: 'SUBDIRECTORA DE ADMINISTRACIÓN Y FINANZAS', unidad: 'subdireccion_administracion_finanzas', jefe: R.DIR }),
    line({ rut: R.JEFE, nombre: 'Jorge Jefe', cargo: 'JEFE DE FINANZAS', unidad: 'subdireccion_administracion_finanzas', jefe: R.SUBA, esc: 'Profesionales', cj: 'Contrata' }),
    line({ rut: R.FUNC, nombre: 'Fabiola Funcionaria', cargo: 'ANALISTA', unidad: 'subdireccion_administracion_finanzas', jefe: R.JEFE, extra: '["ENCARGADA DE PRESUPUESTO"]' }),
    line({ rut: R.INFRA, nombre: 'Patricia Infra', cargo: 'ENCARGADA DE DESARROLLO ORGANIZACIONAL', unidad: 'subdireccion_infraestructura_mantenimiento', jefe: R.DIR }),
    line({ rut: R.INFRA2, nombre: 'Ignacio Infra', cargo: 'ANALISTA DE INFRAESTRUCTURA', unidad: 'subdireccion_infraestructura_mantenimiento', jefe: R.DIR }),
    line({ rut: R.BAJA, nombre: 'Beatriz Baja', cargo: 'ANALISTA', unidad: 'subdireccion_administracion_finanzas', jefe: R.JEFE, activo: false }),
  ].join('\n');
}
export function sampleRutas() {
  return ['unidad_codigo,rut_aprobador_nivel_2,activo',
    `direccion,${R.DIR},true`, `subdireccion_administracion_finanzas,${R.SUBA},true`, `subdireccion_infraestructura_mantenimiento,${R.INFRA},true`].join('\n');
}
