import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, SelectField } from '../../components/ui';
import { api, downloadFile, errorMessage } from '../../lib/api';

interface Options { units: { id: string; name: string }[]; periods: { id: string; from: string; to: string; status: string }[] }
interface Memo { text: string; people: { id: string; name: string }[]; unresolved: number; total: number; missing: string[] }
const d = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('es-CL');

export const useMemoOptions = () => useQuery({ queryKey: ['attendance', 'memo', 'options'], queryFn: () => api<Options>('/attendance/memo/options'), retry: false });

export function MemoPage() {
  const opts = useMemoOptions();
  const [periodId, setPeriodId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [programs, setPrograms] = useState('P 01 y T39');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const period = periodId || opts.data?.periods[0]?.id || '';
  const unit = unitId || (opts.data?.units.length === 1 ? opts.data.units[0].id : '');
  const q = useQuery({
    queryKey: ['attendance', 'memo', period, unit, programs], enabled: !!period && !!unit,
    queryFn: () => api<Memo>(`/attendance/memo/${period}/${unit}?programas=${encodeURIComponent(programs)}`),
  });
  const base = `/api/v1/attendance/memo/${period}/${unit}`;
  const get = (url: string, name: string) => downloadFile(url, name).then(() => setError('')).catch((e) => setError(errorMessage(e)));
  const copy = async () => {
    try { await navigator.clipboard.writeText(q.data!.text); setMsg('Texto copiado. Pégalo en el gestor documental.'); } catch { setError('No fue posible copiar: selecciona el texto y cópialo a mano.'); }
  };
  if (opts.isError) return <Alert tone="warning">Solo Gestión de Personas y los responsables de cada unidad preparan este memorándum.</Alert>;
  if (!opts.data) return <p role="status">Cargando…</p>;
  if (!opts.data.units.length) return <EmptyState title="No eres responsable de ninguna unidad">El memorándum lo prepara el responsable de cada subdirección o Gestión de Personas.</EmptyState>;
  return (
    <>
      <Breadcrumb items={[{ label: 'Asistencia', to: '/asistencia' }, { label: 'Memorándum del libro de asistencia' }]} />
      <PageTitle>Memorándum del libro de asistencia</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Prepara el memorándum que la unidad envía a Gestión de Personas, con un anexo de asistencia por funcionario. El número y la fecha quedan en blanco:
        los asigna el gestor documental al registrarlo y firmarlo.
      </p>
      <Card>
        <div className="grid gap-3 md:grid-cols-3">
          <SelectField label="Período" value={period} onChange={(e) => setPeriodId(e.target.value)}>
            {opts.data.periods.map((p) => <option key={p.id} value={p.id}>{d(p.from)} al {d(p.to)}{p.status === 'CERRADO' ? ' (cerrado)' : ''}</option>)}
          </SelectField>
          <SelectField label="Unidad" value={unit} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Seleccione</option>{opts.data.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </SelectField>
          <FormField label="Funcionarios (programas)" value={programs} onChange={(e) => setPrograms(e.target.value)} />
        </div>
        {!opts.data.periods.length && <p className="text-sm">Aún no hay libros de asistencia cargados.</p>}
      </Card>
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data && (
        <>
          {q.data.unresolved > 0 && <Alert tone="warning">Quedan {q.data.unresolved} de {q.data.total} día(s) sin justificar o sin autorizar en esta unidad. Conviene resolverlos antes de enviar el memorándum.</Alert>}
          {q.data.missing.length > 0 && <Alert tone="warning">Falta definir en el organigrama: {q.data.missing.join(' y ')}. Esos nombres quedan en blanco.</Alert>}
          {msg && <Alert tone="success">{msg}</Alert>}
          {error && <Alert tone="danger">{error}</Alert>}
          <Card title="Memorándum">
            <pre className="whitespace-pre-wrap rounded border border-[var(--color-border)] bg-white p-3 text-sm">{q.data.text}</pre>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" onClick={copy}>Copiar texto</Button>
              <Button type="button" variant="secondary" onClick={() => get(`${base}/pdf?programas=${encodeURIComponent(programs)}`, 'memo-asistencia.pdf')}>Descargar borrador (PDF)</Button>
            </div>
          </Card>
          <Card title={`Anexos (${q.data.people.length})`}>
            <ul className="space-y-1">
              {q.data.people.map((p) => (
                <li key={p.id}><button type="button" className="underline" onClick={() => get(`${base}/anexo/${p.id}`, `Asistencia ${p.name}.pdf`)}>Asistencia {p.name} (PDF)</button></li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
