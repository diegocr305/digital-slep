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

/** Adaptador de firma. El login ClaveÚnica no equivale a firma electrónica. */
export interface SignatureProvider {
  readonly name: 'MOCK' | 'FIRMAGOB';
  /** Solo true cuando el resultado tiene validez de firma real. */
  readonly legallyValid: boolean;
  requestSignature(input: { documentId: string; pdf: Buffer; signers: SignerRef[]; idempotencyKey: string }): Promise<SignatureOutcome>;
}

/** Solo development/test. El PDF "firmado" lleva la marca de simulación en el nombre y no tiene validez. */
export class MockSignatureProvider implements SignatureProvider {
  readonly name = 'MOCK' as const;
  readonly legallyValid = false;

  constructor(private readonly nodeEnv: string) {
    if (nodeEnv === 'production') throw new Error('MockSignatureProvider prohibido en producción');
  }

  async requestSignature(input: { documentId: string; pdf: Buffer }): Promise<SignatureOutcome> {
    return { externalId: `mock-${input.documentId}`, status: 'FIRMADO', signedPdf: input.pdf };
  }
}

/** Pendiente: requiere credenciales habilitadas y el Manual de Integración API oficial. */
export class FirmaGobProvider implements SignatureProvider {
  readonly name = 'FIRMAGOB' as const;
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
        return new FirmaGobProvider();
      },
    },
  ],
  exports: [SIGNATURE_PROVIDER],
})
export class SignatureModule {}
