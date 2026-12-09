import type { CsvTemplate } from './csvTemplate';

/** Planillas de ejemplo de las cargas masivas. Todo es ficticio (RUN, nombres, correos y teléfonos). */
export const DIRECTORIO_TEMPLATE: CsvTemplate = {
  filename: 'plantilla-directorio-establecimientos.csv',
  header: ['N°', 'RBD', 'Establecimiento', 'Director', 'RUT', 'Email Institucional', 'Celular', 'Dirección'],
  rows: [
    ['1', '9001', 'Escuela de Ejemplo Uno', 'Ana María Ejemplo Pérez', '11.111.111-1', 'ana.ejemplo@slepvalparaiso.cl', '911111111', 'CALLE FICTICIA 100, CERRO EJEMPLO'],
    ['1', '9001', 'Escuela de Ejemplo Uno', 'Luis Ejemplo Soto', '22.222.222-2', 'luis.ejemplo@slepvalparaiso.cl', '', 'SUBROGANTE'],
    ['2', '9002', 'Liceo de Ejemplo Dos', 'Carla Ejemplo Rojas', '33.333.333-3', 'carla.ejemplo@slepvalparaiso.cl', '922222222 933333333', 'AVENIDA FICTICIA 200'],
  ],
};
export const ORG_FUNCIONARIOS_TEMPLATE: CsvTemplate = {
  filename: 'plantilla-funcionarios.csv',
  header: ['rut', 'nombres', 'apellido_paterno', 'apellido_materno', 'nombre_completo', 'correo_electronico', 'cargo', 'cargos_adicionales', 'unidad_codigo', 'rut_jefatura', 'activo', 'escalafon', 'calidad_juridica', 'grado', 'termino_contrato', 'observaciones', 'id_funcionario_rrhh', 'simple_usuario_id'],
  rows: [
    ['11.111.111-1', 'Ana', 'Ejemplo', 'Pérez', 'Ana Ejemplo Pérez', 'ana.ejemplo@slepvalparaiso.cl', 'DIRECTORA EJECUTIVA', '[]', 'direccion', '', 'true', 'DIRECTIVO', 'PLANTA', '1', '', '', '', ''],
    ['22.222.222-2', 'Luis', 'Ejemplo', 'Soto', 'Luis Ejemplo Soto', 'luis.ejemplo@slepvalparaiso.cl', 'ANALISTA', '[]', 'direccion', '11.111.111-1', 'true', 'PROFESIONAL', 'CONTRATA', '10', '2026-12-31', '', '', ''],
  ],
};
export const ORG_RUTAS_TEMPLATE: CsvTemplate = {
  filename: 'plantilla-rutas-aprobacion.csv',
  header: ['unidad_codigo', 'rut_aprobador_nivel_2', 'activo'],
  rows: [['direccion', '11.111.111-1', 'true']],
};
export const ORG_AREA_USUARIOS_TEMPLATE: CsvTemplate = {
  filename: 'plantilla-area-usuarios.csv',
  header: ['rut', 'rut_jefatura'],
  rows: [['22.222.222-2', '11.111.111-1']],
};