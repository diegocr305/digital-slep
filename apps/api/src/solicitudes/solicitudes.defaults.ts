import type { FieldDef } from '../tickets/ticket-fields';

const F = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'label' | 'type'>): FieldDef => ({ required: true, ...f });

export interface SuggestedType {
  code: string;
  prefix: string;
  name: string;
  description: string;
  procedureCode: string | null;
  audience: 'INTERNO' | 'ESTABLECIMIENTO' | 'AMBOS';
  fields: FieldDef[];
  responseDays: number;
  letterTo: string | null;
  letterBody: string | null;
}

const DEPROV = 'Departamento Provincial de Educación Valparaíso e Isla de Pascua (DEPROV)';

/**
 * Tipos de solicitud sugeridos. Son BORRADORES: los campos, el plazo y el texto de la carta se confirman con el área responsable
 * (ver docs/salidas-pedagogicas.md, sección 4) y se ajustan en «Administrar solicitudes». Quedan apagados hasta que se designe
 * quién revisa y se encienda cada tipo.
 */
export const SUGGESTED_TYPES: SuggestedType[] = [
  {
    code: 'SALIDA_PEDAGOGICA', prefix: 'SP', name: 'Salida pedagógica', procedureCode: 'PT-SER00605-00024', audience: 'ESTABLECIMIENTO', responseDays: 5,
    description: 'El establecimiento solicita al Servicio una salida pedagógica. Se resuelve por revisión técnico-pedagógica y se comunica al DEPROV.',
    fields: [
      F({ key: 'fecha_salida', label: 'Fecha de la salida', type: 'date' }),
      F({ key: 'hora_salida', label: 'Hora de salida', type: 'text', help: 'Formato 24 horas, por ejemplo 08:30.' }),
      F({ key: 'hora_regreso', label: 'Hora de regreso', type: 'text', help: 'Formato 24 horas, por ejemplo 16:00.' }),
      F({ key: 'destino', label: 'Destino (lugar y dirección)', type: 'text' }),
      F({ key: 'objetivo', label: 'Objetivo pedagógico y vínculo con el plan del establecimiento', type: 'longtext' }),
      F({ key: 'cursos', label: 'Curso o cursos que participan', type: 'text' }),
      F({ key: 'cantidad_estudiantes', label: 'Cantidad de estudiantes', type: 'text', help: 'Solo la cantidad. No se piden nombres ni RUN de estudiantes.' }),
      F({ key: 'cantidad_adultos', label: 'Cantidad de adultos que acompañan', type: 'text' }),
      F({ key: 'transporte', label: 'Transporte', type: 'select', options: ['Bus contratado', 'Transporte público', 'A pie', 'Otro'] }),
      F({ key: 'transporte_detalle', label: 'Empresa y patente del transporte (si corresponde)', type: 'text', required: false }),
      F({ key: 'autorizacion', label: 'Autorización de apoderados', type: 'select', options: ['Se cuenta con la autorización escrita de todos los apoderados', 'Falta autorización de algunos apoderados'] }),
      F({ key: 'observaciones', label: 'Observaciones', type: 'longtext', required: false }),
    ],
    letterTo: DEPROV,
    letterBody: [
      'Junto con saludar, se informa que el Servicio Local de Educación Pública de Valparaíso ha revisado la solicitud {{solicitud}} del establecimiento {{establecimiento}} (RBD {{rbd}}) para realizar una salida pedagógica.',
      'Fecha: {{datos.fecha_salida}}, de {{datos.hora_salida}} a {{datos.hora_regreso}}. Destino: {{datos.destino}}. Curso(s): {{datos.cursos}}. Estudiantes: {{datos.cantidad_estudiantes}}. Adultos que acompañan: {{datos.cantidad_adultos}}. Transporte: {{datos.transporte}}.',
      'Objetivo pedagógico: {{datos.objetivo}}',
      'Se comunica para su conocimiento y fines que correspondan.',
    ].join('\n\n'),
  },
  {
    code: 'CALENDARIO_ESCOLAR', prefix: 'CE', name: 'Modificación del calendario escolar', procedureCode: null, audience: 'ESTABLECIMIENTO', responseDays: 5,
    description: 'El establecimiento solicita una modificación de su calendario escolar.',
    fields: [
      F({ key: 'tipo', label: 'Tipo de modificación', type: 'select', options: ['Suspensión de clases', 'Cambio de fecha de una actividad', 'Ajuste de jornada', 'Otra'] }),
      F({ key: 'fecha_desde', label: 'Desde', type: 'date' }),
      F({ key: 'fecha_hasta', label: 'Hasta', type: 'date', required: false }),
      F({ key: 'motivo', label: 'Motivo', type: 'longtext' }),
      F({ key: 'recuperacion', label: 'Cómo se recuperan las clases o actividades', type: 'longtext', required: false }),
    ],
    letterTo: null, letterBody: null,
  },
  {
    code: 'ACOMPANAMIENTO_TECNICO', prefix: 'AT', name: 'Acompañamiento técnico en formación integral', procedureCode: null, audience: 'ESTABLECIMIENTO', responseDays: 5,
    description: 'El establecimiento solicita acompañamiento técnico del Servicio en temáticas de formación integral.',
    fields: [
      F({ key: 'tema', label: 'Temática', type: 'text' }),
      F({ key: 'descripcion', label: 'Qué necesita y por qué', type: 'longtext' }),
      F({ key: 'fecha_sugerida', label: 'Fecha sugerida', type: 'date', required: false }),
    ],
    letterTo: null, letterBody: null,
  },
];
