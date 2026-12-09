/**
 * Jurídica: expedientes de sumarios, descargos y recursos administrativos, y documentos para procesos judiciales.
 * Es el catálogo que comparten la API y la web: tipos, etapas, calidades, hitos y plazos en días hábiles.
 *
 * Los plazos del sumario administrativo y de la investigación sumaria salen del Manual de sumario administrativo e investigación sumaria
 * (REX N.º 3494 de 2021, tabla N.º 2). Los demás son una propuesta provisoria (`provisional`) que Jurídica debe confirmar y se editan en cada expediente.
 */
import { addDays, isBusinessDay } from './permits';

export const LEGAL_TYPES = ['SUMARIO', 'INVESTIGACION_SUMARIA', 'DESCARGOS', 'RECURSO', 'JUDICIAL'] as const;
export type LegalType = (typeof LEGAL_TYPES)[number];
export const LEGAL_TYPE_LABEL: Record<LegalType, string> = {
  SUMARIO: 'Sumario administrativo', INVESTIGACION_SUMARIA: 'Investigación sumaria', DESCARGOS: 'Descargos', RECURSO: 'Recurso administrativo', JUDICIAL: 'Proceso judicial',
};
export const LEGAL_TYPE_PREFIX: Record<LegalType, string> = { SUMARIO: 'SUM', INVESTIGACION_SUMARIA: 'ISU', DESCARGOS: 'DES', RECURSO: 'REC', JUDICIAL: 'JUD' };

/** Submódulos de Jurídica (cada uno es un módulo del catálogo que se enciende o apaga y se asigna por persona). */
export const LEGAL_MODULES = ['juridica_sumarios', 'juridica_recursos', 'juridica_judicial'] as const;
export type LegalModule = (typeof LEGAL_MODULES)[number];
export const LEGAL_MODULE_OF_TYPE: Record<LegalType, LegalModule> = {
  SUMARIO: 'juridica_sumarios', INVESTIGACION_SUMARIA: 'juridica_sumarios', DESCARGOS: 'juridica_recursos', RECURSO: 'juridica_recursos', JUDICIAL: 'juridica_judicial',
};
export const LEGAL_MODULE_LABEL: Record<LegalModule, string> = {
  juridica_sumarios: 'Sumarios e investigaciones sumarias', juridica_recursos: 'Descargos y recursos administrativos', juridica_judicial: 'Documentos para procesos judiciales',
};

export const LEGAL_REGIMES = ['P01', 'P02'] as const;
export type LegalRegime = (typeof LEGAL_REGIMES)[number];
export const LEGAL_REGIME_LABEL: Record<LegalRegime, string> = { P01: 'Programa 01 (administración central)', P02: 'Programa 02 (establecimientos)' };

export interface StageDef { code: string; label: string }
export const LEGAL_STAGES: Record<LegalType, StageDef[]> = {
  SUMARIO: [
    { code: 'INSTRUCCION', label: 'Instrucción' }, { code: 'INVESTIGACION', label: 'Investigación' }, { code: 'ACUSACION', label: 'Acusación' },
    { code: 'RESOLUCION', label: 'Resolución' }, { code: 'IMPUGNACION', label: 'Impugnación' }, { code: 'CERRADO', label: 'Cerrado' },
  ],
  INVESTIGACION_SUMARIA: [
    { code: 'INSTRUCCION', label: 'Instrucción' }, { code: 'INVESTIGACION', label: 'Investigación' }, { code: 'ACUSACION', label: 'Cargos y descargos' },
    { code: 'RESOLUCION', label: 'Resolución' }, { code: 'IMPUGNACION', label: 'Impugnación' }, { code: 'CERRADO', label: 'Cerrada' },
  ],
  DESCARGOS: [{ code: 'RECEPCION', label: 'Recepción' }, { code: 'ANALISIS', label: 'Análisis' }, { code: 'RESPUESTA', label: 'Respuesta' }, { code: 'CERRADO', label: 'Cerrado' }],
  RECURSO: [{ code: 'RECEPCION', label: 'Recepción' }, { code: 'ADMISIBILIDAD', label: 'Admisibilidad' }, { code: 'RESOLUCION', label: 'Resolución' }, { code: 'NOTIFICACION', label: 'Notificación' }, { code: 'CERRADO', label: 'Cerrado' }],
  JUDICIAL: [{ code: 'PREPARACION', label: 'Preparación' }, { code: 'PRESENTADO', label: 'Presentado' }, { code: 'SEGUIMIENTO', label: 'Seguimiento' }, { code: 'CERRADO', label: 'Cerrado' }],
};
export const stageLabel = (type: LegalType, code: string) => LEGAL_STAGES[type].find((s) => s.code === code)?.label ?? code;

/** Calidades de quien interviene en un expediente. Definen qué puede hacer. */
export const LEGAL_ACCESS_ROLES = ['FISCAL', 'INVESTIGADOR', 'ABOGADO', 'ACTUARIO', 'COLABORADOR', 'LECTOR'] as const;
export type LegalAccessRole = (typeof LEGAL_ACCESS_ROLES)[number];
export const LEGAL_ACCESS_LABEL: Record<LegalAccessRole, string> = {
  FISCAL: 'Fiscal', INVESTIGADOR: 'Investigador/a', ABOGADO: 'Abogado/a responsable', ACTUARIO: 'Actuario/a', COLABORADOR: 'Colaborador/a', LECTOR: 'Lectura',
};
/** Quienes conducen el expediente: cambian de etapa, registran hitos y plazos. */
export const LEGAL_LEADS: readonly LegalAccessRole[] = ['FISCAL', 'INVESTIGADOR', 'ABOGADO'];
/** Quienes además trabajan en él: citaciones, documentos, archivos y participantes. */
export const LEGAL_WRITERS: readonly LegalAccessRole[] = [...LEGAL_LEADS, 'ACTUARIO', 'COLABORADOR'];

export const LEGAL_PARTY_KINDS = ['INCULPADO', 'DENUNCIANTE', 'TESTIGO', 'AFECTADO', 'RECURRENTE', 'DEMANDANTE', 'DEMANDADO', 'OTRO'] as const;
export const LEGAL_PARTY_LABEL: Record<(typeof LEGAL_PARTY_KINDS)[number], string> = {
  INCULPADO: 'Inculpado/a', DENUNCIANTE: 'Denunciante', TESTIGO: 'Testigo', AFECTADO: 'Afectado/a', RECURRENTE: 'Recurrente', DEMANDANTE: 'Demandante', DEMANDADO: 'Demandado/a', OTRO: 'Otro',
};
export const LEGAL_HEARING_KINDS = ['DECLARACION', 'DECLARACION_INCULPADO', 'CAREO', 'INSPECCION', 'NOTIFICACION', 'AUDIENCIA', 'OTRA'] as const;
export const LEGAL_HEARING_LABEL: Record<(typeof LEGAL_HEARING_KINDS)[number], string> = {
  DECLARACION: 'Declaración', DECLARACION_INCULPADO: 'Declaración del inculpado', CAREO: 'Careo', INSPECCION: 'Inspección visual', NOTIFICACION: 'Notificación', AUDIENCIA: 'Audiencia', OTRA: 'Otra diligencia',
};
export const LEGAL_MODALITIES = ['PRESENCIAL', 'VIDEO', 'ESCRITA'] as const;
export const LEGAL_MODALITY_LABEL: Record<(typeof LEGAL_MODALITIES)[number], string> = { PRESENCIAL: 'Presencial', VIDEO: 'Videoconferencia', ESCRITA: 'Por escrito' };
export const LEGAL_HEARING_STATUSES = ['PROGRAMADA', 'REPROGRAMADA', 'REALIZADA', 'NO_COMPARECE', 'SUSPENDIDA'] as const;
export const LEGAL_HEARING_STATUS_LABEL: Record<(typeof LEGAL_HEARING_STATUSES)[number], string> = {
  PROGRAMADA: 'Programada', REPROGRAMADA: 'Reprogramada', REALIZADA: 'Realizada', NO_COMPARECE: 'No compareció', SUSPENDIDA: 'Suspendida',
};
export const LEGAL_NOTICE_VIAS = ['PERSONAL', 'CARTA_CERTIFICADA', 'CORREO', 'OTRA'] as const;
export const LEGAL_NOTICE_LABEL: Record<(typeof LEGAL_NOTICE_VIAS)[number], string> = { PERSONAL: 'Entrega personal', CARTA_CERTIFICADA: 'Carta certificada', CORREO: 'Correo electrónico', OTRA: 'Otra vía' };

// ---------- plazos ----------
export interface DeadlineRule {
  code: string;
  label: string;
  /** Días hábiles por tipo de procedimiento. Falta = no corre un plazo automático. */
  days: Partial<Record<LegalType, number>>;
  /** Plazo que no sale del manual: se propone y Jurídica lo confirma. */
  provisional?: boolean;
  /** Se puede ampliar hasta este máximo de días hábiles desde el inicio (descargos: 10). */
  maxDays?: Partial<Record<LegalType, number>>;
}
export const DEADLINE_RULES: DeadlineRule[] = [
  { code: 'INVESTIGACION', label: 'Cierre de la investigación', days: { SUMARIO: 20, INVESTIGACION_SUMARIA: 5 } },
  { code: 'RECUSACION', label: 'Recusación del fiscal o actuario', days: { SUMARIO: 2, INVESTIGACION_SUMARIA: 2 } },
  { code: 'CARGOS', label: 'Formular cargos o solicitar sobreseimiento', days: { SUMARIO: 3 } },
  { code: 'DESCARGOS', label: 'Descargos del inculpado', days: { SUMARIO: 5, INVESTIGACION_SUMARIA: 2 }, maxDays: { SUMARIO: 10 } },
  { code: 'PRUEBA', label: 'Período probatorio especial', days: { SUMARIO: 20, INVESTIGACION_SUMARIA: 3 } },
  { code: 'VISTA', label: 'Vista fiscal', days: { SUMARIO: 5, INVESTIGACION_SUMARIA: 2 } },
  { code: 'RESOLUCION_DIRECTOR', label: 'Resolución del Director Ejecutivo', days: { INVESTIGACION_SUMARIA: 2 } },
  { code: 'REPOSICION', label: 'Recurso de reposición', days: { SUMARIO: 5, INVESTIGACION_SUMARIA: 2 } },
  { code: 'RESOLVER_REPOSICION', label: 'Resolver la reposición', days: { SUMARIO: 5, INVESTIGACION_SUMARIA: 2 } },
  { code: 'PLAZO_RECURSO', label: 'Plazo para recurrir', days: { RECURSO: 5 }, provisional: true },
  { code: 'PLAZO_DESCARGOS', label: 'Plazo para presentar descargos', days: { DESCARGOS: 5 }, provisional: true },
  { code: 'RESPUESTA', label: 'Respuesta del Servicio', days: {}, provisional: true },
];
export const deadlineRule = (code: string) => DEADLINE_RULES.find((r) => r.code === code);
export const deadlineDays = (type: LegalType, code: string): number | null => deadlineRule(code)?.days[type] ?? null;

/** Fecha en que vence un plazo de `days` días hábiles contado desde el día siguiente a `from` (lunes a viernes, sin festivos). */
export function addBusinessDays(from: string, days: number, holidays: ReadonlySet<string>): string {
  let d = from;
  let left = Math.max(0, Math.floor(days));
  while (left > 0) { d = addDays(d, 1); if (isBusinessDay(d, holidays)) left--; }
  return d;
}
/** Días hábiles que faltan para `due` desde `today` (negativo si ya venció). */
export function businessDaysLeft(today: string, due: string, holidays: ReadonlySet<string>): number {
  if (due === today) return 0;
  const sign = due > today ? 1 : -1;
  const [a, b] = sign === 1 ? [today, due] : [due, today];
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (isBusinessDay(d, holidays)) n++;
  return sign * n;
}

// ---------- hitos ----------
export interface MilestoneDef {
  code: string;
  label: string;
  help: string;
  /** Etapa a la que pasa el expediente. */
  toStage?: string;
  /** Plazos que da por cumplidos. */
  completes?: string[];
  /** Plazos que empiezan a correr desde la fecha del hito. */
  starts?: string[];
  /** Cierra el expediente. */
  closes?: boolean;
}
export const MILESTONES: Record<LegalType, MilestoneDef[]> = {
  SUMARIO: [
    { code: 'NOTIFICACION_INCULPADO', label: 'Notificación del sumario al inculpado', help: 'Se informa quién es fiscal y actuario. Corre el plazo de recusación.', starts: ['RECUSACION'] },
    { code: 'CIERRE_INVESTIGACION', label: 'Cierre de la investigación', help: 'Resolución fiscal que declara cerrada la investigación. Pasa a Acusación.', toStage: 'ACUSACION', completes: ['INVESTIGACION'], starts: ['CARGOS'] },
    { code: 'FORMULACION_CARGOS', label: 'Notificación de la formulación de cargos', help: 'Desde esta fecha corren los días para presentar descargos.', toStage: 'ACUSACION', completes: ['CARGOS'], starts: ['DESCARGOS'] },
    { code: 'PERIODO_PROBATORIO', label: 'Apertura del período probatorio especial', help: 'Si el fiscal acoge diligencias pedidas en los descargos.', starts: ['PRUEBA'] },
    { code: 'DESCARGOS_RECIBIDOS', label: 'Recepción de los descargos', help: 'Cumple el plazo de descargos y corre el de la vista fiscal.', completes: ['DESCARGOS', 'PRUEBA'], starts: ['VISTA'] },
    { code: 'VISTA_FISCAL', label: 'Vista fiscal remitida al Director Ejecutivo', help: 'Pasa a Resolución.', toStage: 'RESOLUCION', completes: ['VISTA'] },
    { code: 'RESOLUCION_DIRECTOR', label: 'Resolución del Director Ejecutivo', help: 'Aprueba o rechaza la vista, ordena nuevas diligencias o corrige vicios. Pasa a Impugnación.', toStage: 'IMPUGNACION' },
    { code: 'NOTIFICACION_RESOLUCION', label: 'Notificación de la resolución a los afectados', help: 'Desde esta fecha corre el plazo para reponer.', starts: ['REPOSICION'] },
    { code: 'REPOSICION_PRESENTADA', label: 'Reposición presentada', help: 'Cumple el plazo para reponer y corre el plazo para resolverla.', completes: ['REPOSICION'], starts: ['RESOLVER_REPOSICION'] },
    { code: 'TERMINO', label: 'Término del sumario', help: 'Constancia y cierre. No admite más hitos.', toStage: 'CERRADO', closes: true },
  ],
  INVESTIGACION_SUMARIA: [
    { code: 'NOTIFICACION_INCULPADO', label: 'Notificación al afectado', help: 'Corre el plazo de recusación.', starts: ['RECUSACION'] },
    { code: 'CIERRE_INVESTIGACION', label: 'Término de la investigación y cargos', help: 'Se formulan cargos, si procede. Corre el plazo para responderlos.', toStage: 'ACUSACION', completes: ['INVESTIGACION'], starts: ['DESCARGOS'] },
    { code: 'PERIODO_PROBATORIO', label: 'Prueba del inculpado', help: 'Si el afectado la solicita.', starts: ['PRUEBA'] },
    { code: 'DESCARGOS_RECIBIDOS', label: 'Recepción de los descargos', help: 'Corre el plazo de la vista o informe de término.', completes: ['DESCARGOS', 'PRUEBA'], starts: ['VISTA'] },
    { code: 'VISTA_FISCAL', label: 'Vista o informe de término remitido', help: 'Pasa a Resolución. Corre el plazo del Director Ejecutivo.', toStage: 'RESOLUCION', completes: ['VISTA'], starts: ['RESOLUCION_DIRECTOR'] },
    { code: 'RESOLUCION_DIRECTOR', label: 'Resolución del Director Ejecutivo', help: 'Pasa a Impugnación.', toStage: 'IMPUGNACION', completes: ['RESOLUCION_DIRECTOR'] },
    { code: 'NOTIFICACION_RESOLUCION', label: 'Notificación de la resolución', help: 'Desde esta fecha corre el plazo para reponer.', starts: ['REPOSICION'] },
    { code: 'REPOSICION_PRESENTADA', label: 'Reposición presentada', help: 'Corre el plazo para resolverla.', completes: ['REPOSICION'], starts: ['RESOLVER_REPOSICION'] },
    { code: 'TERMINO', label: 'Término de la investigación sumaria', help: 'Constancia y cierre.', toStage: 'CERRADO', closes: true },
  ],
  DESCARGOS: [
    { code: 'DESCARGOS_RECIBIDOS', label: 'Descargos recibidos', help: 'Cumple el plazo y pasa a Análisis.', toStage: 'ANALISIS', completes: ['PLAZO_DESCARGOS'] },
    { code: 'RESPUESTA_EMITIDA', label: 'Respuesta emitida', help: 'Pasa a Respuesta.', toStage: 'RESPUESTA', completes: ['RESPUESTA'] },
    { code: 'TERMINO', label: 'Cerrar el expediente', help: 'No admite más hitos.', toStage: 'CERRADO', closes: true },
  ],
  RECURSO: [
    { code: 'RECURSO_PRESENTADO', label: 'Recurso presentado', help: 'Cumple el plazo para recurrir y pasa a Admisibilidad.', toStage: 'ADMISIBILIDAD', completes: ['PLAZO_RECURSO'] },
    { code: 'ADMISIBLE', label: 'Declarado admisible', help: 'Pasa a Resolución.', toStage: 'RESOLUCION' },
    { code: 'RESOLUCION_RECURSO', label: 'Resolución del recurso', help: 'Pasa a Notificación.', toStage: 'NOTIFICACION', completes: ['RESPUESTA'] },
    { code: 'TERMINO', label: 'Cerrar el expediente', help: 'Resolución notificada. No admite más hitos.', toStage: 'CERRADO', closes: true },
  ],
  JUDICIAL: [
    { code: 'PRESENTADO', label: 'Escrito o demanda presentada', help: 'Pasa a Presentado.', toStage: 'PRESENTADO' },
    { code: 'SEGUIMIENTO', label: 'Pasa a seguimiento', help: 'Hay una resolución o actuación que esperar.', toStage: 'SEGUIMIENTO' },
    { code: 'TERMINO', label: 'Cerrar el expediente', help: 'No admite más hitos.', toStage: 'CERRADO', closes: true },
  ],
};
export const milestoneOf = (type: LegalType, code: string) => MILESTONES[type].find((m) => m.code === code);

/** Plazos que empiezan al abrir el expediente (con la fecha de la resolución que lo origina). */
export const OPENING_DEADLINES: Record<LegalType, string[]> = {
  SUMARIO: ['INVESTIGACION'], INVESTIGACION_SUMARIA: ['INVESTIGACION'], DESCARGOS: ['PLAZO_DESCARGOS'], RECURSO: ['PLAZO_RECURSO'], JUDICIAL: [],
};
export const FIRST_STAGE: Record<LegalType, string> = { SUMARIO: 'INSTRUCCION', INVESTIGACION_SUMARIA: 'INSTRUCCION', DESCARGOS: 'RECEPCION', RECURSO: 'RECEPCION', JUDICIAL: 'PREPARACION' };

/** Variables que se pueden usar en las plantillas de documentos, con su explicación. */
export const LEGAL_TEMPLATE_VARS: { key: string; help: string }[] = [
  { key: 'expediente', help: 'Código del expediente (ej. SUM-2026-001)' }, { key: 'tipo', help: 'Tipo de procedimiento' }, { key: 'titulo', help: 'Materia o título' },
  { key: 'rex_numero', help: 'N.º de la resolución que origina el expediente' }, { key: 'rex_fecha', help: 'Fecha de esa resolución' }, { key: 'fecha', help: 'Fecha de hoy, en texto' },
  { key: 'fiscal', help: 'Fiscal o investigador/a designado' }, { key: 'actuario', help: 'Actuario/a designado' }, { key: 'abogado', help: 'Abogado/a responsable' },
  { key: 'inculpado', help: 'Primer inculpado/a (o recurrente, demandado)' }, { key: 'inculpado_run', help: 'RUN del primero' }, { key: 'participante', help: 'Persona elegida al crear el documento' },
  { key: 'participante_run', help: 'RUN de esa persona' }, { key: 'participante_cargo', help: 'Cargo de esa persona' },
];
