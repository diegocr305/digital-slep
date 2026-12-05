/**
 * Genera PDF de ejemplo de los tres formularios de permisos (datos ficticios) para revisar el diseño.
 *   npx tsx src/scripts/permit-pdf-sample.ts <carpeta-de-salida>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { PermitKind } from '@slep/shared';
import { buildVerification } from '../documents/verification';
import { PermitPdfData, renderPermit } from '../permits/permit.pdf';

const out = process.argv[2] ?? '.';
mkdirSync(out, { recursive: true });
const base = async (kind: PermitKind): Promise<PermitPdfData> => ({
  requestId: '3f2b8c1e-0000-4000-8000-000000000001', version: 1, createdAt: new Date('2026-07-28T15:00:00Z'), kind,
  requester: { name: 'Funcionaria de Ejemplo Prueba', run: '12.345.678-5', position: 'Analista', unit: 'Subdirección de Ejemplo' },
  startDate: '2026-07-31', endDate: '2026-08-14', amount: 11, dayPart: null, balanceAtRequest: 15, watermark: 'AMBIENTE QA - SIN VALIDEZ',
  signers: [
    { role: 'SOLICITANTE', name: 'Funcionaria de Ejemplo Prueba', title: 'Solicitante' },
    { role: 'JEFATURA', name: 'Jefe Directo de Ejemplo', title: 'Jefatura directa' },
    { role: 'RESPONSABLE', name: 'Subdirectora de Ejemplo', title: 'Subdirectora' },
    { role: 'GDP', name: null, title: 'Gestión de Personas' },
  ],
  verification: await buildVerification('https://digital-qa.slepvalparaiso.gob.cl', 'ABCDEFGHJKMNPQRS'),
});

(async () => {
  const fl = await base('FERIADO_LEGAL');
  const pa = { ...(await base('PERMISO_ADMINISTRATIVO')), amount: 1, endDate: '2026-07-31', reason: 'Trámites personales / familiares', exceptionReason: 'Trámite notarial urgente' };
  const pc = { ...(await base('PERMISO_COMPENSATORIO')), amount: 3, endDate: '2026-07-31', reason: 'Motivos personales', startTime: '07:30', endTime: '16:30' };
  for (const [name, d] of [['feriado', fl], ['administrativo', pa], ['compensatorio', pc]] as const) {
    writeFileSync(path.join(out, `${name}.pdf`), await renderPermit(d));
    console.log('ok', name);
  }
})();
