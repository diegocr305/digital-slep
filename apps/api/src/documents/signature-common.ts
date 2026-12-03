export type SignerAuthProvider = 'claveunica' | 'google' | 'dev';

/** Evidencia de quién firma: se arma en el controlador a partir de la sesión del servidor. */
export interface SigningContext {
  /** Método con que el firmante ingresó en esta sesión. */
  provider: SignerAuthProvider;
  /** claveunica:<ambiente> | google:workspace | dev-simulado */
  authMethod: string;
  /** Momento de la autenticación que respalda la firma (null si no aplica). */
  authAt: Date | null;
  /** true con identidad simulada de desarrollo: no se exige autenticación reciente y el PDF lo declara. */
  simulated: boolean;
  ip?: string;
  userAgent?: string;
}

const IDENTITY_TEXT: Record<SignerAuthProvider, string> = {
  claveunica: 'Mi identidad fue verificada mediante ClaveÚnica.',
  google: 'Mi identidad fue verificada mediante mi cuenta institucional de Google Workspace.',
  dev: 'Mi identidad fue simulada en un ambiente de desarrollo.',
};

/**
 * Texto que el firmante acepta expresamente. Se guarda junto a su firma.
 * Debe coincidir con el que muestra el frontend (apps/web/src/features/movements/MovementDetailPage.tsx).
 */
export function declarationFor(provider: SignerAuthProvider) {
  return 'Declaro haber revisado el documento identificado por su hash SHA-256 y lo firmo con firma electrónica simple, ' +
    `aceptando su contenido. ${IDENTITY_TEXT[provider]}`;
}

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
  if (m.startsWith('google')) return 'Cuenta institucional Google Workspace';
  const env = m.split(':')[1];
  return env && env !== 'production' ? `ClaveÚnica (${env})` : 'ClaveÚnica';
}

/** true si la evidencia corresponde a un ambiente de pruebas (identidad simulada o ClaveÚnica sandbox/QA). */
export function isTestAuth(m?: string | null) {
  return !!m && (m.startsWith('dev') || (m.startsWith('claveunica:') && m !== 'claveunica:production'));
}