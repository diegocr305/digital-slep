import type { Notice } from '../notifications/notify.service';
import { santiagoTime } from './marcaje.rules';
/** Vía por la que se hizo la marca, en palabras de la persona. */
export function receiptVia(channel: string, authMethod: string): string {
  if (channel === 'QR') return 'Celular (código QR)';
  if (authMethod.startsWith('claveunica')) return 'Tableta con ClaveÚnica';
  if (authMethod.startsWith('google')) return 'Tableta con cuenta institucional';
  return 'Tableta con RUN y PIN';
}
/** Número de comprobante: parte de la huella de la marca, que es única y no se puede alterar. */
export const receiptCode = (hash: string) => `C-${hash.slice(0, 10).toUpperCase()}`;
/** Aviso con el comprobante de una marca (se envía al correo institucional de la persona). */
export function receiptNotice(m: { kind: string; at: Date; hash: string; channel: string; status: string; authMethod: string; note: string | null }, siteName: string, repeat: string | null = null): Notice {
  const what = m.kind === 'ENTRADA' ? 'entrada' : 'salida';
  const time = santiagoTime(m.at);
  const date = m.at.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return {
    subject: `Comprobante de ${what}: ${time}`,
    title: `Registramos tu ${what}`,
    intro: [`Tu ${what} quedó registrada a las ${time}.`],
    items: [`Fecha: ${date}`, `Hora (Chile): ${time}`, `Lugar: ${siteName}`, `Vía: ${receiptVia(m.channel, m.authMethod)}`, `N.º de comprobante: ${receiptCode(m.hash)}`],
    alert: [repeat ? `${repeat} Es solo un aviso: si fue intencional, no tienes que hacer nada. Si fue un error, deberás rectificarlo en la justificación de asistencia.` : '', m.status === 'OBSERVADA' ? `Esta marca quedó observada y Gestión de Personas la revisará. ${(m.note ?? '').split(' · ')[0]}`.trim() : ''].filter(Boolean).join(' ') || undefined,
    steps: ['Si algo no corresponde, avisa a Gestión de Personas el mismo día.'],
    button: { label: 'Ver mis marcas', to: '/marcaje' },
    footer: 'Comprobante automático de tu marca de asistencia. Si hay un error, avisa a Gestión de Personas.',
  };
}
