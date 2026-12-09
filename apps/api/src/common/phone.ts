/**
 * Celular chileno en las planillas: acepta «+56 9 1234 5678», «569…», un número con espacios sobrantes o dos números en la misma celda
 * («958694954 989960808», «976185674 - 983686965»). Devuelve el primero con 9 dígitos que empieza en 9.
 */
export function firstMobile(raw: string | undefined | null): { phone: string | null; more: boolean; bad: boolean } {
  const digits = (raw ?? '').replace(/\D/g, '');
  const found = [...digits.matchAll(/(?:56)?(9\d{8})/g)].map((m) => m[1]);
  if (found.length) return { phone: found[0], more: found.length > 1, bad: false };
  return { phone: null, more: false, bad: digits.length > 0 };
}
