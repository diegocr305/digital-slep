import type { FieldDef } from './ticket-fields';

/**
 * Catálogo inicial de la mesa de TI. Es solo un punto de partida: todo se puede editar, apagar o agregar desde «Administrar la mesa de ayuda».
 * Las respuestas NO llevan claves ni cuentas reales: la clave provisoria se genera una distinta cada vez ({{clave_provisoria}}).
 */
export const TI_QUEUE = { code: 'TI', name: 'Soporte tecnológico (TI)', description: 'Equipos, red, cuentas, claves y sistemas' };

const F = (f: Partial<FieldDef> & Pick<FieldDef, 'key' | 'label' | 'type'>): FieldDef => ({ required: true, ...f });
const NOMBRE = F({ key: 'nombre', label: 'Nombre completo de la persona', type: 'text', prefill: 'nombre' });
const RUT = F({ key: 'rut', label: 'RUN de la persona', type: 'rut', prefill: 'rut' });
const ESTAB = (required = false) => F({ key: 'establecimiento', label: required ? 'Establecimiento' : 'Escuela o jardín (si corresponde)', type: 'school', required });

export const INTRANET_REPLY = [
  'Estimado/a {{nombre}},',
  '',
  'Junto con saludar, le informamos que la administración de la intranet no se encuentra a cargo del área de Tecnologías de la Información.',
  '',
  'Para cualquier solicitud o consulta relacionada con esta plataforma, incluida la clave de acceso, le recomendamos comunicarse directamente con el equipo responsable a través del correo electrónico remuneraciones@slepvalparaiso.cl.',
  '',
  'Esta solicitud se cierra automáticamente. Si necesita algo más de Tecnologías de la Información, cree una solicitud nueva.',
].join('\n');

export const DEFAULT_CATEGORIES: { name: string; priority: string; slaHours: number; useOwnSla?: boolean; description?: string; fields?: FieldDef[]; autoReply?: string; autoClose?: boolean; audience?: 'INTERNO' | 'ESTABLECIMIENTO' | 'AMBOS' }[] = [
  {
    name: 'Restablecer o cambiar contraseña', priority: 'ALTA', slaHours: 8, description: 'Cuenta institucional (correo, Microsoft 365, Google). La clave provisoria se entrega en esta misma solicitud.',
    fields: [NOMBRE, RUT, ESTAB(false), F({ key: 'cuenta', label: 'Cuenta o correo cuya clave se restablece', type: 'text' }), F({ key: 'correo_alternativo', label: 'Correo alternativo de contacto', type: 'email', help: 'Para avisarle si hace falta algo más. La clave no se envía por ahí: se entrega en esta solicitud.' })],
  },
  {
    name: 'Creación de cuentas', priority: 'MEDIA', slaHours: 11, useOwnSla: true, description: 'Alta de cuentas para funcionarios nuevos o reemplazos.',
    fields: [
      ESTAB(false),
      F({ key: 'personas', label: 'Personas a las que se crea la cuenta', type: 'longtext', help: 'Una persona por línea, separado por punto y coma: RUN; Nombre completo; Cargo; Calidad jurídica; Estamento; E.E. que contrata; Departamento o unidad; Jefatura directa; Fecha desde; Fecha hasta (solo si es reemplazo). También puede adjuntar una planilla.' }),
    ],
  },
  {
    name: 'Office y licencias Microsoft', priority: 'MEDIA', slaHours: 16, description: 'Activar o instalar Microsoft Office con la cuenta institucional.',
    fields: [F({ key: 'cuenta', label: 'Cuenta que usará la licencia', type: 'text' }), F({ key: 'estado', label: '¿Office está instalado en el computador?', type: 'select', options: ['Sí, ya está instalado', 'No está instalado', 'No lo sé'] })],
  },
  {
    name: 'Visita técnica a establecimiento', priority: 'MEDIA', slaHours: 58, useOwnSla: true, description: 'Solicitud de visita del equipo de TI a una escuela o jardín.',
    fields: [ESTAB(true), F({ key: 'motivo', label: 'Motivo de la visita', type: 'longtext' }), F({ key: 'fechas', label: 'Días y horarios en que pueden recibirnos', type: 'text', required: false })],
  },
  { name: 'Equipo con falla', priority: 'ALTA', slaHours: 16, fields: [F({ key: 'equipo', label: 'Equipo (marca, modelo o código de inventario)', type: 'text', required: false }), F({ key: 'ubicacion', label: 'Dónde está el equipo', type: 'text', required: false })] },
  { name: 'Internet o red', priority: 'ALTA', slaHours: 16, fields: [ESTAB(false)] },
  { name: 'Instalación de software', priority: 'MEDIA', slaHours: 24, fields: [F({ key: 'software', label: 'Programa que necesita', type: 'text' })] },
  { name: 'Solicitud de equipo o accesorio', priority: 'MEDIA', slaHours: 115, useOwnSla: true },
  { name: 'Cuenta, clave o acceso', priority: 'ALTA', slaHours: 8 },
  { name: 'Clave o consulta de la intranet', priority: 'BAJA', slaHours: 8, description: 'La intranet no la administra TI: se responde sola y se cierra.', autoReply: INTRANET_REPLY, autoClose: true },
  { name: 'Otra consulta de TI', priority: 'MEDIA', slaHours: 24 },
  // ---- Para el personal de escuelas y jardines (se identifican con su ficha: no piden nombre, RUN ni establecimiento) ----
  {
    name: 'Falla de computador, impresora o proyector', priority: 'ALTA', slaHours: 16, audience: 'ESTABLECIMIENTO',
    fields: [
      F({ key: 'equipo', label: 'Qué equipo es', type: 'select', options: ['Computador de escritorio', 'Notebook', 'Impresora', 'Proyector o pantalla', 'Otro'] }),
      F({ key: 'ubicacion', label: 'Dónde está (sala, oficina, biblioteca)', type: 'text' }),
      F({ key: 'inventario', label: 'Código de inventario o número de serie (si lo tiene)', type: 'text', required: false }),
      F({ key: 'detalle', label: 'Qué le pasa', type: 'longtext' }),
    ],
  },
  {
    name: 'Sin internet o red lenta', priority: 'ALTA', slaHours: 16, audience: 'ESTABLECIMIENTO',
    fields: [
      F({ key: 'alcance', label: 'A quién afecta', type: 'select', options: ['A todo el establecimiento', 'A una sala o sector', 'A un solo equipo'] }),
      F({ key: 'desde', label: 'Desde cuándo ocurre', type: 'text' }),
      F({ key: 'detalle', label: 'Detalle (opcional)', type: 'longtext', required: false }),
    ],
  },
  {
    name: 'Correo, cuentas y claves', priority: 'ALTA', slaHours: 8, audience: 'ESTABLECIMIENTO', description: 'Restablecer una clave, crear o revisar una cuenta. La clave provisoria se entrega en esta misma solicitud, no por correo.',
    fields: [
      F({ key: 'motivo', label: 'Qué necesita', type: 'select', options: ['Restablecer una clave', 'Crear una cuenta nueva', 'Otra consulta de cuentas'] }),
      F({ key: 'cuenta', label: 'Cuenta o correo (o nombre y RUN de la persona si es una cuenta nueva)', type: 'text' }),
      F({ key: 'detalle', label: 'Detalle (opcional)', type: 'longtext', required: false }),
    ],
  },
  {
    name: 'Activar Office o licencias', priority: 'MEDIA', slaHours: 16, audience: 'ESTABLECIMIENTO',
    fields: [F({ key: 'cuenta', label: 'Cuenta que usará la licencia', type: 'text' }), F({ key: 'estado', label: '¿Office está instalado en el computador?', type: 'select', options: ['Sí, ya está instalado', 'No está instalado', 'No lo sé'] })],
  },
  {
    name: 'Pedir visita técnica', priority: 'MEDIA', slaHours: 58, useOwnSla: true, audience: 'ESTABLECIMIENTO', description: 'Para trabajos que no se pueden resolver a distancia.',
    fields: [F({ key: 'motivo', label: 'Motivo de la visita', type: 'longtext' }), F({ key: 'fechas', label: 'Días y horarios en que pueden recibirnos', type: 'text', required: false })],
  },
  { name: 'Otra consulta de TI del establecimiento', priority: 'MEDIA', slaHours: 24, audience: 'ESTABLECIMIENTO' },
];

/** Horario de atención de TI por defecto (lunes a jueves 07:30 a 19:00, viernes 07:30 a 18:00). Se ajusta por día en la administración. */
export const DEFAULT_HOURS = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMin: 450, endMin: weekday === 5 ? 1080 : 1140 }));
/**
 * Plazos sugeridos para TI, en minutos hábiles (horario de la cola: lunes a jueves 07:30 a 19:00 y viernes 07:30 a 18:00; un día hábil son 690 minutos).
 * Pensados para un servicio que atiende a oficinas y a establecimientos: lo urgente (sin clases, sin red, cuenta bloqueada en horario de trabajo) se atiende en horas;
 * lo rutinario, en días hábiles. La primera respuesta es la primera señal humana, no la solución.
 *   URGENTE: responder en 30 min y resolver en 4 h.    ALTA: 1 h y 8 h (un día de trabajo).
 *   MEDIA: 4 h y 2 días hábiles.                        BAJA: 1 día hábil y 5 días hábiles.
 * Algunos tipos tienen plazo propio porque dependen de visitas o de compras (ver `useOwnSla` en las categorías).
 */
export const DEFAULT_SLA = [
  { priority: 'URGENTE', firstResponseMin: 30, resolutionMin: 240 },
  { priority: 'ALTA', firstResponseMin: 60, resolutionMin: 480 },
  { priority: 'MEDIA', firstResponseMin: 240, resolutionMin: 1380 },
  { priority: 'BAJA', firstResponseMin: 690, resolutionMin: 3450 },
];

export const DEFAULT_REPLIES: { title: string; folder: string; action: 'NINGUNA' | 'ESPERA' | 'RESUELTO'; body: string }[] = [
  {
    title: 'Clave provisoria (cambio de contraseña)', folder: 'Cuentas y claves', action: 'RESUELTO',
    body: ['Estimado/a {{nombre}},', '', 'Junto con saludar, se asigna la clave provisoria {{clave_provisoria}} para la cuenta: {{datos.cuenta}}', '', 'Al ingresar se le solicitará reemplazarla por una contraseña definitiva.', '', 'Recordar que la clave provisoria tiene una validez de 24 horas. Pasado ese plazo dejará de mostrarse en esta solicitud.'].join('\n'),
  },
  {
    title: 'Solicitud de datos para cambio de contraseña', folder: 'Cuentas y claves', action: 'ESPERA',
    body: ['Estimado/a {{nombre}},', '', 'Junto con saludar, se solicitan los siguientes datos para el cambio de contraseña:', '', '- Nombre completo', '- RUN', '- Escuela o jardín al que pertenece', '- Correo alternativo de contacto', '', 'Quedamos atentos.'].join('\n'),
  },
  {
    title: 'Envío de cuentas creadas', folder: 'Cuentas y claves', action: 'RESUELTO',
    body: ['Estimado/a {{nombre}},', '', 'Junto con saludar, se realiza el envío de las cuentas solicitadas:', '', 'Cuenta: ______________  Clave provisoria: {{clave_provisoria}}', 'Cuenta: ______________  Clave provisoria: {{clave_provisoria}}', '', 'Al ingresar por primera vez, deberá utilizar la clave provisoria de su cuenta. El sistema solicitará cambiarla por una contraseña definitiva, ya que tiene una vigencia de 24 horas.', '', '(Borre las líneas que no use antes de enviar.)'].join('\n'),
  },
  {
    title: 'Solicitud de datos para creación de cuentas', folder: 'Cuentas y claves', action: 'ESPERA',
    body: ['Estimado/a {{nombre}},', '', 'Favor enviar los datos de sus funcionarios en el formato indicado, a fin de proceder con la creación de las cuentas solicitadas:', '', '- RUN', '- Nombre completo', '- Cargo', '- Calidad jurídica', '- Estamento', '- Establecimiento que contrata', '- Departamento o unidad', '- Jefatura directa', '- Fecha desde', '- Fecha hasta (solo si es reemplazo)'].join('\n'),
  },
  {
    title: 'Activación de Microsoft Office', folder: 'Office y licencias', action: 'RESUELTO',
    body: [
      'Estimado/a {{nombre}},', '', 'Se asigna la licencia solicitada para la cuenta {{datos.cuenta}}. Clave provisoria: {{clave_provisoria}}', '',
      'Si Microsoft Office ya está instalado en el computador:', '1. Abra cualquier aplicación de Office, por ejemplo Word.', '2. En la esquina superior derecha, seleccione Iniciar sesión.', '3. Inicie sesión con la cuenta indicada. Office quedará activado.', '',
      'Si Microsoft Office no está instalado:', '1. Ingrese a https://www.office.com/ e inicie sesión con la cuenta indicada.', '2. Haga clic en «Instalar aplicaciones», arriba a la derecha, y siga las instrucciones del instalador.', '', 'Cualquier consulta, nos la hace llegar.',
    ].join('\n'),
  },
  {
    title: 'Propuesta de visita técnica', folder: 'Visitas', action: 'ESPERA',
    body: ['Estimado/a {{nombre}},', '', 'De acuerdo con la agenda de visitas del Departamento de Tecnologías de la Información, podríamos acercarnos al establecimiento el día ____, en el horario de ____ horas, con el fin de realizar la visita correspondiente.', '', 'Quedamos atentos a su confirmación, o bien a la indicación de otro día u horario que le resulte más conveniente.'].join('\n'),
  },
  { title: 'No corresponde a TI: intranet', folder: 'Derivaciones', action: 'RESUELTO', body: INTRANET_REPLY },
];
