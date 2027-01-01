/**
 * Cliente de API. Con ClaveÚnica la identidad viaja en la cookie de sesión HttpOnly (el frontend no la ve).
 * En modo de desarrollo "dev" se usa la cabecera x-dev-run, que el backend ignora en modo claveunica.
 */
import { useQuery } from '@tanstack/react-query';

const KEY = 'slep.dev.run';
/** Debe coincidir con CSRF_HEADER / CSRF_VALUE del backend (apps/api/src/app.setup.ts). */
export const CSRF_HEADERS = { 'x-requested-with': 'slep-digital' };

export const devSession = {
  get: () => sessionStorage.getItem(KEY),
  set: (run: string) => sessionStorage.setItem(KEY, run),
  clear: () => sessionStorage.removeItem(KEY),
};

export interface ApiIssue { path: string; message: string }
export class ApiError extends Error {
  constructor(public status: number, public body: { code?: string; message?: string | string[]; issues?: ApiIssue[]; [k: string]: unknown }) {
    super(Array.isArray(body?.message) ? body.message.join('; ') : (body?.message ?? `Error ${status}`));
  }
}

/** Mensaje legible para mostrar al usuario a partir de cualquier error de la API. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.body.issues?.length) return e.body.issues.map((i) => i.message).join('; ');
    if (e.status === 413) return 'El archivo supera el tamaño máximo permitido.';
    if (e.status === 403) return 'No tiene permisos para esta acción.';
    return e.message;
  }
  return 'Ocurrió un error inesperado. Intente nuevamente.';
}

function headersFor(init: RequestInit & { json?: unknown }) {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(CSRF_HEADERS)) headers.set(k, v);
  const run = import.meta.env.DEV ? devSession.get() : null;
  if (run) headers.set('x-dev-run', run);
  if (init.json !== undefined) headers.set('content-type', 'application/json');
  return headers;
}

async function request<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await fetch(url, { ...init, headers: headersFor(init), body: init.json !== undefined ? JSON.stringify(init.json) : init.body, credentials: 'same-origin' });
  if (res.status === 401) endExpiredSession(url);
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return res.json() as Promise<T>;
}
/**
 * Sesión vencida o invalidada en el servidor: una API protegida respondió 401 mientras se usaba la plataforma.
 * Se vuelve al login con aviso. `/me` y `/auth/*` se excluyen porque su 401 es el estado normal de "sin sesión".
 */
function endExpiredSession(url: string) {
  if (url === '/api/v1/me' || url.startsWith('/auth/')) return;
  if (import.meta.env.DEV && devSession.get()) return;
  if (window.location.pathname.startsWith('/login')) return;
  window.location.assign('/login?motivo=sesion_expirada');
}

export const api = <T>(path: string, init?: RequestInit & { json?: unknown }) => request<T>(`/api/v1${path}`, init);
export const authApi = <T>(path: string, init?: RequestInit & { json?: unknown }) => request<T>(`/auth${path}`, init);

/** Envía un archivo como multipart/form-data (campo "file"). */
export function upload<T>(path: string, file: File, query = '') {
  const form = new FormData();
  form.append('file', file);
  return api<T>(`${path}${query}`, { method: 'POST', body: form });
}

/** Envía varios archivos como multipart/form-data, cada uno con su nombre de campo. */
export function uploadFiles<T>(path: string, files: Record<string, File | undefined>, query = '') {
  const form = new FormData();
  for (const [k, f] of Object.entries(files)) if (f) form.append(k, f);
  return api<T>(`${path}${query}`, { method: 'POST', body: form });
}
/** Descarga un PDF autorizado y lo guarda con el nombre indicado. */
export async function downloadDocument(documentId: string, signed: boolean, filename: string) {
  const res = await fetch(`/api/v1/documents/${documentId}/download${signed ? '?signed=true' : ''}`, { headers: headersFor({}), credentials: 'same-origin' });
  if (res.status === 401) endExpiredSession('/api/v1/documents');
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface Me { id: string; run: string; fullName: string; roles: string[]; acting?: { userId: string; fullName: string }[]; replacedBy?: { userId: string; fullName: string } | null; authMethod: 'claveunica' | 'google' | 'dev' }
export interface AuthConfig { identityProvider: 'dev' | 'session'; deploymentEnv: 'production' | 'qa' | 'development'; loginMethods: ('claveunica' | 'google')[]; claveunicaEnv: 'sandbox' | 'qa' | 'production' | null }
/** simple: firma electrónica simple disponible. provider/enabled: firma electrónica avanzada (FirmaGob). */
export interface AppConfig { signature: { simple: boolean; provider: 'MOCK' | 'FIRMAGOB' | 'DISABLED'; enabled: boolean; legallyValid: boolean } }

export const useAppConfig = () => useQuery({ queryKey: ['app-config'], queryFn: () => api<AppConfig>('/config'), staleTime: 5 * 60_000 });

export const TI_STAFF = ['ADMIN_PLATAFORMA', 'ADMIN_TI', 'OPERADOR_TI'];
export const TI_ADMINS = ['ADMIN_PLATAFORMA', 'ADMIN_TI'];
export const READ_ALL = [...TI_STAFF, 'AUDITOR', 'CONSULTA_SERVICIOS_GENERALES'];
export const hasAny = (me: Me | null, roles: string[]) => !!me?.roles.some((r) => roles.includes(r));

/** Descarga el PDF de una solicitud de permiso (original o con constancia de firma). */
export async function downloadPermit(id: string, signed: boolean, filename: string) {
  const res = await fetch(`/api/v1/permits/${id}/download${signed ? '?signed=true' : ''}`, { headers: headersFor({}), credentials: 'same-origin' });
  if (res.status === 401) endExpiredSession('/api/v1/documents');
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const GDP_ROLES = ['GESTION_PERSONAS', 'ADMIN_PLATAFORMA'];

/** Envía campos de texto y, si hay, un archivo (campo "file") como multipart. */
export function postForm<T>(path: string, fields: Record<string, string | undefined>, file?: File | File[]) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== '') form.append(k, v);
  if (Array.isArray(file)) for (const f of file) form.append('files', f);
  else if (file) form.append('file', file);
  return api<T>(path, { method: 'POST', body: form });
}
/** Descarga un archivo autorizado por el servidor y lo guarda con el nombre indicado. */
/** Trae un PDF (GET, o POST con JSON) para mostrarlo en pantalla. */
export async function fetchPdf(url: string, json?: unknown): Promise<Blob> {
  const res = await fetch(url, { method: json === undefined ? 'GET' : 'POST', headers: headersFor({ json }), body: json === undefined ? undefined : JSON.stringify(json), credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return new Blob([await res.blob()], { type: 'application/pdf' });
}export async function downloadFile(url: string, filename: string) { return downloadFrom(url, filename); }
async function downloadFrom(url: string, filename: string) {
  const res = await fetch(url, { headers: headersFor({}), credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
/** Abre un archivo en otra pestaña para verlo sin descargarlo (PDF e imágenes); cualquier otro formato se descarga. */
export async function openFile(url: string, filename = 'archivo') {
  const win = window.open('', '_blank');
  try {
    const res = await fetch(url, { headers: headersFor({}), credentials: 'same-origin' });
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
    const blob = await res.blob();
    const viewable = blob.type === 'application/pdf' || /^image\/(png|jpe?g)$/.test(blob.type);
    const blobUrl = URL.createObjectURL(blob);
    if (!viewable) {
      win?.close();
      const a = document.createElement('a');
      a.href = blobUrl; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    } else if (win) win.location.href = blobUrl;
    else window.open(blobUrl, '_blank');
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
  } catch (e) { win?.close(); throw e; }
}/** Descarga un archivo que el servidor arma a partir de un envío JSON (POST), por ejemplo un Excel con los casos elegidos. */
export async function downloadPost(url: string, json: unknown, filename: string) {
  const res = await fetch(url, { method: 'POST', headers: headersFor({ json }), body: JSON.stringify(json), credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
/** Respaldo de un convenio ADP EE, si la persona tiene acceso a él. */
export const downloadEvidence = (agreementId: string, evidenceId: string, filename: string) =>
  downloadFrom(`/api/v1/planning/adp-ee/agreements/${agreementId}/evidence/${evidenceId}`, filename);
/** Adjunto de un ticket, si la persona lo puede ver. */
export const downloadTicketFile = (ticketId: string, evidenceId: string, filename: string) =>
  downloadFrom(`/api/v1/tickets/${ticketId}/evidence/${evidenceId}`, filename);
/** Consolidado de justificaciones de un período (CSV) para Gestión de Personas. */
export const downloadAttendanceCsv = (periodId: string, filename: string) => downloadFrom(`/api/v1/attendance/gdp/periods/${periodId}/export`, filename);