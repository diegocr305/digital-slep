import { useState } from 'react';
import { Alert, Button, Card, FormField } from '../../../components/ui';
import { downloadFile, errorMessage } from '../../../lib/api';
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }).slice(0, 7);
/** Libro de Excel del mes: resumen, por tipo, por agente, por establecimiento y detalle de cada solicitud. */
export function MonthlyTab({ queueId }: { queueId: string }) {
  const [month, setMonth] = useState(thisMonth());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try { await downloadFile(`/api/v1/tickets/report/monthly?month=${month}${queueId ? `&queueId=${queueId}` : ''}`, `mesa-ayuda-${month}.xlsx`); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card title="Reporte mensual">
      <p className="mb-3">Descarga un libro de Excel con las solicitudes creadas en el mes: resumen de cumplimiento, detalle por tipo, por agente y por establecimiento, y el detalle de cada solicitud.</p>
      <div className="grid gap-3 md:grid-cols-3">
        <FormField label="Mes" type="month" value={month} onChange={(e) => setMonth(e.target.value)} max={thisMonth()} />
        <div className="flex items-end"><Button type="button" disabled={busy || !/^\d{4}-\d{2}$/.test(month)} onClick={go}>{busy ? 'Preparando…' : 'Descargar el libro'}</Button></div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      <p className="mt-3 text-sm text-[var(--color-muted)]">No incluye lo importado de Freshdesk ni las duplicadas fusionadas. Cada descarga queda en la auditoría.</p>
    </Card>
  );
}