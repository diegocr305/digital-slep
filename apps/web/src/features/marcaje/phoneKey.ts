/**
 * Clave aleatoria de este celular para el marcaje (celular de confianza). Se genera una vez y queda en el almacenamiento del navegador
 * o de la app instalada. No identifica al equipo fuera de SLEP Digital; el servidor guarda solo su huella.
 * Si se borran los datos del sitio, o se usa otro navegador, el celular se ve como uno nuevo y debe registrarse otra vez.
 */
const STORAGE_KEY = 'slep.marcaje.celular';
export function phoneKey(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && /^[A-Za-z0-9_-]{22,64}$/.test(saved)) return saved;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(STORAGE_KEY, key);
    return key;
  } catch {
    return ''; // sin almacenamiento disponible: el servidor la tratará como «celular sin identificar»
  }
}

/**
 * Extrae el código de un QR de tableta. Solo acepta enlaces de este mismo sitio a /marcar con un código v1;
 * cualquier otro QR se rechaza y nunca se abre (protección contra QR falsos pegados encima).
 */
export function tokenFromQr(text: string, origin = window.location.origin): string | null {
  try {
    const url = new URL(text.trim());
    if (url.origin !== origin || url.pathname !== '/marcar') return null;
    const t = url.searchParams.get('t') ?? '';
    return /^v1\.[A-Za-z0-9_.-]{10,600}$/.test(t) ? t : null;
  } catch {
    return null;
  }
}
