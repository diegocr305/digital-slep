/** Normaliza un RUN chileno a formato "12345678-5" (sin puntos, DV en mayúscula). */
export function normalizeRun(input: string): string {
  const clean = input.replace(/[.\s]/g, '').toUpperCase();
  const m = /^(\d{1,8})-?([0-9K])$/.exec(clean);
  if (!m) return '';
  return `${parseInt(m[1], 10)}-${m[2]}`;
}

export function computeRunDv(body: number): string {
  let sum = 0;
  let mul = 2;
  for (const d of String(body).split('').reverse()) {
    sum += Number(d) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

export function isValidRun(input: string): boolean {
  const n = normalizeRun(input);
  if (!n) return false;
  const [body, dv] = n.split('-');
  return computeRunDv(Number(body)) === dv;
}
