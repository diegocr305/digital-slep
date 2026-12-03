import { Global, Module } from '@nestjs/common';
import { loadEnv } from '../config/env';

export const SIGNATURE_PROVIDER = Symbol('SIGNATURE_PROVIDER');

export interface SignerRef {
  role: string;
  run: string;
  name: string;
}

export interface SignatureOutcome {
  externalId: string;
  status: 'FIRMADO' | 'EN_PROCESO' | 'RECHAZADO' | 'ERROR';
  /** Documento firmado devuelto por el proveedor (si FIRMADO). */
  signedPdf?: Buffer;
}

/** Adaptador de firma electrónica. El login ClaveÚnica no equivale a firma electrónica. */
export interface SignatureProvider {
  readonly name: 'MOCK' | 'FIRMAGOB' | 'DISABLED';
  /** false = no hay firma electrónica disponible; solo procede el flujo de firma manuscrita digitalizada. */
  readonly enabled: boolean;
  /** Solo true cuando el resultado tiene validez de firma electrónica real. */
  readonly legallyValid: boolean;
  requestSignature(input: { documentId: string; pdf: Buffer; signers: SignerRef[]; idempotencyKey: string }): Promise<SignatureOutcome>;
}

/** Solo development/test. El resultado queda como SIMULADO, con marca de agua y sin validez. */
export class MockSignatureProvider implements SignatureProvider {
  readonly name = 'MOCK' as const;
  readonly enabled = true;
  readonly legallyValid = false;

  constructor(nodeEnv: string) {
    if (nodeEnv === 'production') throw new Error('MockSignatureProvider prohibido en producción');
  }

  async requestSignature(input: { documentId: string; pdf: Buffer }): Promise<SignatureOutcome> {
    return { externalId: `mock-${input.documentId}`, status: 'FIRMADO', signedPdf: input.pdf };
  }
}

/** Firma electrónica no habilitada (producción mientras FirmaGob no esté integrado). */
export class DisabledSignatureProvider implements SignatureProvider {
  readonly name = 'DISABLED' as const;
  readonly enabled = false;
  readonly legallyValid = false;
  async requestSignature(): Promise<SignatureOutcome> {
    throw new Error('Firma electrónica no habilitada');
  }
}

/** Pendiente: requiere credenciales habilitadas y el Manual de Integración API FirmaGob v.17 (manuales/firmagob). */
export class FirmaGobProvider implements SignatureProvider {
  readonly name = 'FIRMAGOB' as const;
  readonly enabled = true;
  readonly legallyValid = true;
  async requestSignature(): Promise<SignatureOutcome> {
    throw new Error('Integración FirmaGob pendiente: credenciales no habilitadas');
  }
}

@Global()
@Module({
  providers: [
    {
      provide: SIGNATURE_PROVIDER,
      useFactory: (): SignatureProvider => {
        const env = loadEnv();
        if (env.SIGNATURE_PROVIDER === 'mock') return new MockSignatureProvider(env.NODE_ENV);
        if (env.SIGNATURE_PROVIDER === 'disabled') return new DisabledSignatureProvider();
        return new FirmaGobProvider();
      },
    },
  ],
  exports: [SIGNATURE_PROVIDER],
})
export class SignatureModule {}
