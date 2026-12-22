/** Clave del código de la tableta en el navegador y marca de que la persona salió a ClaveÚnica desde la tableta. */
export const KIOSK_KEY = 'slep-tableta';
export const KIOSK_CU_FLAG = 'slep-tableta-cu';
const MAX_AGE_MS = 10 * 60_000;
/** ¿Esta tableta mandó recién a una persona a ClaveÚnica? (para devolverla a la pantalla de la tableta al terminar) */
export function kioskCuPending(): boolean {
  const t = Number(localStorage.getItem(KIOSK_CU_FLAG));
  return !!localStorage.getItem(KIOSK_KEY) && t > 0 && Date.now() - t < MAX_AGE_MS;
}
export const clearKioskCu = () => localStorage.removeItem(KIOSK_CU_FLAG);