/** Evidencia de quién firma: se arma en el controlador a partir de la sesión del servidor. */
export interface SigningContext {
  /** claveunica:<ambiente> | dev-simulado */
  authMethod: string;
  /** Momento de la autenticación que respalda la firma (null si no aplica). */
  authAt: Date | null;
  /** true con identidad simulada de desarrollo: no se exige autenticación reciente y el PDF lo declara. */
  simulated: boolean;
  ip?: string;
  userAgent?: string;
}

/** Texto que el firmante acepta expresamente. Se guarda junto a su firma. */
export const FES_DECLARATION =
  'Declaro haber revisado el documento identificado por su hash SHA-256 y lo firmo con firma electrónica simple, ' +
  'aceptando su contenido. Mi identidad fue verificada mediante ClaveÚnica.';

export const SIGNER_ROLE_LABEL: Record<string, string> = {
  FUNCIONARIO: 'Funcionario/a',
  TI: 'Tecnología e Informática',
};

/** RUN enmascarado para documentos y verificación pública: ***678-5. */
export function maskRun(run: string) {
  return run.replace(/^(\d*?)(\d{1,3})-([\dK])$/i, (_m, _a, b, dv) => `***${b}-${dv}`);
}

export function authMethodLabel(m?: string | null) {
  if (!m) return '—';
  if (m.startsWith('dev')) return 'Identidad simulada (desarrollo)';
  const env = m.split(':')[1];
  return env && env !== 'production' ? `ClaveÚnica (${env})` : 'ClaveÚnica';
}
