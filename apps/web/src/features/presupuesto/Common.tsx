import { Link } from 'react-router-dom';
import { DataTable } from '../../components/ui';
import { CdpSummary, TONE_CLASS, toneOf, clp } from './types';

/** Estado con su texto (nunca solo color). */
export function CdpChip({ status, label }: { status: string; label: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-bold ${TONE_CLASS[toneOf(status)]}`}>{label}</span>;
}

/** Tabla de solicitudes con enlace a cada una. `extra` agrega una columna al final. */
export function RequestsTable({ rows, caption, extra }: { rows: CdpSummary[]; caption: string; extra?: { header: string; cell: (r: CdpSummary) => React.ReactNode } }) {
  return (
    <DataTable<CdpSummary>
      caption={caption} rows={rows} rowKey={(r) => r.id}
      columns={[
        { header: 'Solicitud', cell: (r) => <Link className="font-semibold underline" to={`/presupuesto/solicitudes/${r.id}`}>{r.code}</Link> },
        { header: 'Compra', cell: (r) => <>{r.title}<span className="block text-sm text-[var(--color-muted)]">{r.program} · {r.subsidy}</span></> },
        { header: 'Solicita', cell: (r) => <>{r.requester}<span className="block text-sm text-[var(--color-muted)]">{r.unit ?? ''}</span></> },
        { header: 'Total', cell: (r) => clp(r.total) },
        { header: 'Estado', cell: (r) => <CdpChip status={r.status} label={r.statusLabel} /> },
        ...(extra ? [extra] : []),
      ]}
    />
  );
}
