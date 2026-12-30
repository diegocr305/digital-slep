/** Nombres legibles y tono visual de los estados. El estado siempre se muestra con texto, no solo con color. */
export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  // Activos
  DISPONIBLE: { label: 'Disponible', tone: 'success' },
  ASIGNADO: { label: 'Asignado', tone: 'info' },
  EN_REVISION: { label: 'En revisión', tone: 'warning' },
  EN_REPARACION: { label: 'En reparación', tone: 'warning' },
  NO_OPERATIVO: { label: 'No operativo', tone: 'danger' },
  BAJA: { label: 'Baja', tone: 'neutral' },
  PENDIENTE_CONCILIACION: { label: 'Pendiente de conciliación', tone: 'warning' },
  CONCILIADO: { label: 'Conciliado', tone: 'success' },
  OBSERVADO: { label: 'Observado', tone: 'warning' },
  // Movimientos
  BORRADOR: { label: 'Borrador', tone: 'neutral' },
  LISTO_PARA_FIRMA: { label: 'Listo para firma', tone: 'info' },
  FIRMA_EN_PROCESO: { label: 'Firma en proceso', tone: 'info' },
  FIRMADO: { label: 'Firmado', tone: 'success' },
  CERRADO: { label: 'Cerrado', tone: 'neutral' },
  RECHAZADO: { label: 'Rechazado', tone: 'danger' },
  ANULADO: { label: 'Anulado', tone: 'danger' },
  INCIDENCIA_FIRMA: { label: 'Incidencia de firma', tone: 'danger' },
  // Documentos / firma
  PRELIMINAR: { label: 'Preliminar', tone: 'neutral' },
  FINAL: { label: 'Final', tone: 'info' },
  NO_REQUERIDA: { label: 'Sin firma (borrador)', tone: 'neutral' },
  PENDIENTE: { label: 'Pendiente', tone: 'warning' },
  EN_PROCESO: { label: 'En proceso', tone: 'info' },
  PENDIENTE_FIRMA_MANUSCRITA: { label: 'Pendiente de firma manuscrita', tone: 'warning' },
  FIRMA_MANUSCRITA: { label: 'Firma manuscrita digitalizada', tone: 'success' },
  PENDIENTE_FES: { label: 'Firma electrónica simple en curso', tone: 'warning' },
  FIRMA_ELECTRONICA_SIMPLE: { label: 'Firma electrónica simple', tone: 'success' },
  SIMULADO: { label: 'Simulación (sin validez)', tone: 'warning' },
  ERROR: { label: 'Error', tone: 'danger' },
  // Permisos (Gestión de Personas)
  PENDIENTE_SOLICITANTE: { label: 'Pendiente de firma del solicitante', tone: 'warning' },
  PENDIENTE_JEFATURA: { label: 'Pendiente de la jefatura directa', tone: 'warning' },
  PENDIENTE_RESPONSABLE: { label: 'Pendiente del responsable del centro de responsabilidad', tone: 'warning' },
  PENDIENTE_GDP: { label: 'Pendiente de Gestión de Personas', tone: 'info' },
  APROBADA: { label: 'Aprobada', tone: 'success' },
  RECHAZADA: { label: 'Rechazada', tone: 'danger' },
  ANULADA: { label: 'Anulada', tone: 'neutral' },
  // Tareas
  EN_CURSO: { label: 'En curso', tone: 'info' },
  COMPLETADA: { label: 'Completada', tone: 'success' },
  VIGENTE: { label: 'Vigente', tone: 'info' },
  VENCIDO: { label: 'Vencido', tone: 'danger' },
  // CDC (reporte mensual y medios de verificación)
  CDC_SIN_DATOS: { label: 'Sin datos', tone: 'neutral' },
  CDC_BORRADOR: { label: 'Borrador', tone: 'info' },
  CDC_ENVIADO: { label: 'En revisión', tone: 'warning' },
  CDC_DEVUELTO: { label: 'Devuelto', tone: 'danger' },
  CDC_VALIDADO: { label: 'Validado', tone: 'success' },
  CDC_FUTURO: { label: 'Aún no se habilita', tone: 'neutral' },
  CDC_PENDIENTE: { label: 'Pendiente de carga', tone: 'warning' },
  CDC_VENCIDO: { label: 'Plazo vencido', tone: 'danger' },
  CDC_NO_EXIGIBLE: { label: 'No exigible todavía', tone: 'neutral' },
  CDC_CARGADO: { label: 'En revisión', tone: 'warning' },
  CDC_OBSERVADO: { label: 'Con observaciones', tone: 'danger' },
};

export const statusLabel = (s: string) => STATUS[s]?.label ?? s.replaceAll('_', ' ').toLowerCase();
