import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, AppFooter, Button, Card, DataTable, Fields, FormField, PublicHeader, StatusChip } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { usePageMeta } from '../../lib/seo';

interface MovementDoc {
  kind: 'MOVIMIENTO';
  title: string; movementType: string; actaId: string; version: number; template: string; generatedAt: string; movementStatus: string;
  items: { total: number; descriptions: string[]; pendingReturn: number };
  recipient: { name: string; runMasked: string; unit?: string | null };
}
interface PermitDoc {
  kind: 'PERMISO';
  title: string; requestId: string; version: number; template: string; generatedAt: string; permitStatus: string;
  permit: { kind: string; amount: string; startDate: string; endDate: string };
  requester: { name: string; runMasked: string; unit?: string | null };
}
interface CdpDoc {
  kind: 'CDP';
  title: string; version: number; template: string; generatedAt: string; cdpStatus: string;
  cdp: { number: number; year: number; program: string; issuedOn: string | null; amount: number };
}
interface Verification {
  valid: true;
  code: string;
  environment: { production: boolean; note: string | null };
  institution: string;
  document: MovementDoc | PermitDoc | CdpDoc;
  signature: {
    type: string; state: 'firmado' | 'pendiente' | 'anulado' | 'otro'; status: string; originalSha256: string; signedSha256: string | null;
    signers: { role: string; name: string; runMasked: string; status: string; signedAt: string | null; authMethod: string | null }[];
  };
  events: { at: string; label: string }[];
}

const dmy = (iso: string) => iso.split('-').reverse().join('-');
const fmt = (d: string) =>
  new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' }).format(new Date(d));

/** SHA-256 calculado en el navegador: el archivo nunca se envía al servidor. */
async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function FileCheck({ v }: { v: Verification }) {
  const [result, setResult] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  return (
    <Card title="Comprobar un archivo">
      <p className="mb-2 text-sm text-[var(--color-muted)]">Selecciona el PDF que recibiste. Se calcula su huella SHA-256 en tu navegador y se compara con la registrada; el archivo no se sube a ningún servidor.</p>
      <label htmlFor="check-file" className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">Archivo PDF</label>
      <input id="check-file" type="file" accept="application/pdf" className="mb-3 block min-h-[var(--target-min)]"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const h = await sha256Hex(f);
          if (v.signature.signedSha256 && h === v.signature.signedSha256) setResult({ tone: 'success', text: 'El archivo corresponde exactamente al documento firmado registrado.' });
          else if (h === v.signature.originalSha256) setResult({ tone: 'info', text: 'El archivo corresponde al acta original, sin la constancia de firmas.' });
          else setResult({ tone: 'danger', text: 'El archivo NO corresponde a este documento: puede haber sido modificado o ser otro documento.' });
        }} />
      {result && <Alert tone={result.tone}>{result.text}</Alert>}
    </Card>
  );
}

const STATE: Record<Verification['signature']['state'], { tone: 'success' | 'warning' | 'danger' | 'info'; title: string }> = {
  firmado: { tone: 'success', title: 'Documento firmado y registrado en SLEP Digital' },
  pendiente: { tone: 'warning', title: 'Documento registrado, con firmas pendientes' },
  anulado: { tone: 'danger', title: 'Documento ANULADO' },
  otro: { tone: 'info', title: 'Documento registrado' },
};

function CodeForm({ initial = '' }: { initial?: string }) {
  const nav = useNavigate();
  const [code, setCode] = useState(initial);
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/verificar/${encodeURIComponent(code.trim())}`); }}>
      <div className="min-w-64 flex-1"><FormField label="Código de verificación" value={code} onChange={(e) => setCode(e.target.value)} hint="16 caracteres, por ejemplo ABCD-EFGH-JKMN-PQRS" /></div>
      <div className="mb-3"><Button type="submit">Verificar</Button></div>
    </form>
  );
}

export function VerifyPage() {
  const { code } = useParams<{ code?: string }>();
  // La página de verificación se indexa; el resultado de un código concreto, no.
  usePageMeta('Verificar documento', code ? null : '/verificar', 'Verifique la autenticidad de un documento emitido por el Servicio Local de Educación Pública Valparaíso con su código de verificación.');
  const q = useQuery({
    queryKey: ['verify', code], enabled: !!code, retry: false,
    queryFn: () => api<Verification>(`/public/verify/${encodeURIComponent(code!)}`),
  });
  const v = q.data;

  return (
    <div className="min-h-screen bg-[var(--color-bg)]">
      <PublicHeader title="Verificación de documentos" />
      <main id="contenido" className="mx-auto max-w-4xl p-4">
        <h1 className="mb-1 text-[1.75rem] text-[var(--color-ink)]">Verificación de documentos</h1>
        <p className="mb-4 text-[var(--color-muted)]">Comprueba la autenticidad, los firmantes y el estado de un documento emitido por SLEP Digital.</p>

        {!code && <Card><CodeForm /></Card>}
        {code && q.isLoading && <p role="status">Verificando…</p>}
        {code && q.isError && (
          <>
            <Alert tone="danger">
              {q.error instanceof ApiError && q.error.status === 404 ? 'No existe un documento con ese código. Revisa que esté bien escrito.' : 'No fue posible verificar el documento en este momento.'}
            </Alert>
            <Card><CodeForm initial={code} /></Card>
          </>
        )}

        {v && (
          <>
            <Alert tone={STATE[v.signature.state].tone}>
              <span className="block text-base font-bold">{STATE[v.signature.state].title}</span>
              Código {v.code} · {v.signature.type}
            </Alert>
            {v.environment.note && <Alert tone="warning">{v.environment.note}</Alert>}

            <Card title="Documento">
              {v.document.kind === 'CDP' ? (
                <Fields items={[
                  ['Documento', v.document.title], ['Institución', v.institution], ['Programa', v.document.cdp.program], ['Año', String(v.document.cdp.year)],
                  ['Fecha de emisión', v.document.cdp.issuedOn ? dmy(v.document.cdp.issuedOn) : null], ['Monto comprometido por el acto', `$ ${v.document.cdp.amount.toLocaleString('es-CL')}`],
                  ['Estado del certificado', v.document.cdpStatus], ['Generado', fmt(v.document.generatedAt)], ['Versión', `v${v.document.version}`],
                ]} />
              ) : v.document.kind === 'PERMISO' ? (
                <Fields items={[
                  ['Documento', v.document.title], ['Institución', v.institution],
                  ['Funcionario/a', ` ()`], ['Unidad', v.document.requester.unit],
                  ['Tipo', v.document.permit.kind], ['Cantidad', v.document.permit.amount],
                  ['Período', v.document.permit.startDate === v.document.permit.endDate ? dmy(v.document.permit.startDate) : ` al `],
                  ['Generado', fmt(v.document.generatedAt)], ['Versión', `v`],
                  ['Identificador de solicitud', <code key="id" className="text-xs">{v.document.requestId}</code>],
                  ['Estado de la solicitud', v.document.permitStatus],
                ]} />
              ) : (
              <Fields items={[
                ['Documento', v.document.title], ['Tipo de movimiento', v.document.movementType], ['Institución', v.institution],
                ['Funcionario/a', `${v.document.recipient.name} (${v.document.recipient.runMasked})`], ['Unidad', v.document.recipient.unit],
                ['Equipos y accesorios', `${v.document.items.total}: ${v.document.items.descriptions.join(', ')}`],
                ['Generado', fmt(v.document.generatedAt)], ['Versión', `v${v.document.version}`],
                ['Identificador de acta', <code key="id" className="text-xs">{v.document.actaId}</code>],
                ['Estado del movimiento', <StatusChip key="st" status={v.document.movementStatus} />],
              ]} />
              )}
            </Card>

            <Card title="Firmantes">
              <DataTable
                caption="Firmantes del documento"
                rows={v.signature.signers}
                rowKey={(s) => `${s.role}-${s.runMasked}`}
                columns={[
                  { header: 'Calidad', cell: (s) => s.role },
                  { header: 'Nombre', cell: (s) => s.name },
                  { header: 'RUN', cell: (s) => s.runMasked },
                  { header: 'Estado', cell: (s) => <StatusChip status={s.status} /> },
                  { header: 'Fecha y hora', cell: (s) => (s.signedAt ? fmt(s.signedAt) : '—') },
                  { header: 'Autenticación', cell: (s) => s.authMethod ?? '—' },
                ]}
              />
            </Card>

            <Card title="Integridad (SHA-256)">
              <Fields items={[
                ['Acta original', <code key="o" className="break-all text-xs">{v.signature.originalSha256}</code>],
                ['Documento firmado', v.signature.signedSha256 ? <code key="s" className="break-all text-xs">{v.signature.signedSha256}</code> : 'Aún no existe'],
              ]} />
            </Card>

            <FileCheck v={v} />

            <Card title="Historial">
              <ol className="space-y-1">
                {v.events.map((e, i) => <li key={i}><span className="text-sm text-[var(--color-muted)]">{fmt(e.at)}</span> · {e.label}</li>)}
              </ol>
            </Card>
          </>
        )}
        <p className="mt-6 text-center text-sm text-[var(--color-muted)]">Servicio Local de Educación Pública Valparaíso | Gobierno de Chile</p>
      </main>
      <AppFooter />
    </div>
  );
}
