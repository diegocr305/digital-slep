/** Nombres de los datos de la ficha informática de un establecimiento. */
export const TECH_LABEL: Record<string, string> = { conectividad: 'Conectividad', proveedor: 'Proveedor de internet', velocidadMbps: 'Velocidad (Mbps)', computadores: 'Computadores de escritorio', notebooks: 'Notebooks', impresoras: 'Impresoras', laboratorio: 'Laboratorio de computación', encargadoTi: 'Encargado/a de informática', observaciones: 'Observaciones' };
export type FieldType = 'text' | 'longtext' | 'select' | 'date' | 'rut' | 'email' | 'school';
export interface FieldDef { key: string; label: string; type: FieldType; required: boolean; options?: string[]; help?: string; prefill?: 'nombre' | 'rut' | 'correo' }
export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: 'Texto corto', longtext: 'Texto largo', select: 'Lista de opciones', date: 'Fecha', rut: 'RUN', email: 'Correo', school: 'Establecimiento' };

/** 90 -> «1 h 30 min». Los plazos de la mesa son minutos hábiles. */
export function humanMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
}

export const SLA_LABEL: Record<string, string> = { PAUSADO: 'En pausa', VENCIDO: 'Vencido', POR_VENCER: 'Por vencer', EN_PLAZO: 'En plazo', CUMPLIDO: 'Cumplido', FUERA_DE_PLAZO: 'Fuera de plazo' };
const TONE: Record<string, string> = {
  PAUSADO: 'bg-[#e0e0e0] text-[#373737]', VENCIDO: 'bg-[#ffebef] text-[#be0a1f]', POR_VENCER: 'bg-[#fbe9e7] text-[#bf360c]', EN_PLAZO: 'bg-[#e3f2fd] text-[#0d47a1]',
  CUMPLIDO: 'bg-[#e8f5e9] text-[#1b5e20]', FUERA_DE_PLAZO: 'bg-[#fbe9e7] text-[#bf360c]',
};
/** Estado del plazo con su texto (nunca solo color). */
export function SlaChip({ state }: { state: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${TONE[state] ?? TONE.EN_PLAZO}`}>{SLA_LABEL[state] ?? state}</span>;
}

export const ROLE_LABEL: Record<string, string> = { AGENTE: 'Agente', SUPERVISOR: 'Supervisor/a', LECTOR: 'Solo lectura' };
export const SCOPE_LABEL: Record<string, string> = { TODOS: 'Todos los tickets de la cola', GRUPO: 'Los de sus grupos y los asignados a él/ella', PROPIOS: 'Solo los asignados a él/ella' };
export const ACTION_LABEL: Record<string, string> = { NINGUNA: 'No cambia el estado', ESPERA: 'Pasa a «Esperando respuesta»', RESUELTO: 'Pasa a «Resuelto»' };
export const WEEKDAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const VARIABLES = ['{{nombre}}', '{{nombre_corto}}', '{{ticket}}', '{{categoria}}', '{{cola}}', '{{agente}}', '{{cargo}}', '{{establecimiento}}', '{{datos.campo}}', '{{clave_provisoria}}'];

export const minToTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const timeToMin = (s: string) => { const [h, m] = s.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
