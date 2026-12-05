import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BALANCE_CSV_COLUMNS, PERMIT_KIND_LABEL, PERMIT_STATUS_LABEL, PermitKind } from '@slep/shared';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle, SelectField, StatusChip, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage, upload } from '../../lib/api';
import { Balance, Permit, amountText, num, period } from './types';

type Tab = 'solicitudes' | 'saldos' | 'festivos';
const TAB_LABEL: Record<Tab, string> = { solicitudes: 'Solicitudes', saldos: 'Saldos', festivos: 'Festivos' };

function Requests() {
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['permits', 'all', status, kind, query, page],
    queryFn: () => api<{ total: number; pageSize: number; data: Permit[] }>(`/permits/all?status=${status}&kind=${kind}&query=${encodeURIComponent(query)}&page=${page}`),
  });
  return (
    <Card>
      <div className="grid gap-x-4 md:grid-cols-3">
        <FormField label="Buscar por nombre o RUN" type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <SelectField label="Estado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Todos</option>
          {Object.entries(PERMIT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
        <SelectField label="Tipo" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="">Todos</option>
          {Object.entries(PERMIT_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
      </div>
      {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
      {q.data && (
        <>
          <DataTable<Permit>
            caption="Solicitudes de permisos"
            rows={q.data.data}
            rowKey={(p) => p.id}
            columns={[
              { header: 'Funcionario/a', cell: (p) => p.requester.name },
              { header: 'Tipo', cell: (p) => <Link className="underline" to={`/permisos/${p.id}`}>{p.kindLabel}</Link> },
              { header: 'Período', cell: (p) => period(p) },
              { header: 'Cantidad', cell: (p) => amountText(p) },
              { header: 'Estado', cell: (p) => <StatusChip status={p.status} /> },
            ]}
          />
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            {q.data.total} solicitudes · página {page}{' '}
            <button className="underline disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>{' · '}
            <button className="underline disabled:opacity-50" disabled={page * q.data.pageSize >= q.data.total} onClick={() => setPage(page + 1)}>Siguiente</button>
          </p>
        </>
      )}
    </Card>
  );
}

interface ImportResult {
  dryRun: boolean; applied: boolean;
  summary: { total: number; validas: number; errores: number; saldos: number };
  rows: { line: number; run: string; fullName: string; errors: string[]; balances: { kind: PermitKind; value: number }[] }[];
}

function BalanceImport() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => upload<ImportResult>('/personas/balances/import', fileRef.current!.files![0], `?dryRun=${dryRun}`),
    onSuccess: (r) => { setResult(r); if (r.applied) qc.invalidateQueries({ queryKey: ['personas-balances'] }); },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'IMPORT_HAS_ERRORS') setResult(e.body as unknown as ImportResult);
      setError(errorMessage(e));
    },
  });
  const template = () => {
    const y = new Date().getFullYear();
    const csv = `${BALANCE_CSV_COLUMNS.join(';')}\r\n12.345.678-5;${y};15;6;10;01-01-${y}\r\n`;
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'plantilla-saldos-permisos.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const go = (dryRun: boolean) => {
    setError(null);
    if (!fileRef.current?.files?.[0]) return setError('Selecciona un archivo CSV.');
    if (!dryRun && !window.confirm('Se reemplazarán los saldos de las personas incluidas en el archivo. ¿Continuar?')) return;
    run.mutate(dryRun);
  };
  return (
    <Card title="Cargar saldos desde CSV">
      <p className="mb-2 text-sm text-[var(--color-muted)]">
        Columnas: <code>{BALANCE_CSV_COLUMNS.join(';')}</code>. El saldo es el <strong>disponible</strong> a la <code>fecha_corte</code> (DD-MM-AAAA; si falta, la fecha de la carga):
        la plataforma descuenta solo lo solicitado después de esa fecha, así puedes volver a cargar el archivo cuando quieras sin descontar dos veces.
        Feriado legal y días administrativos en días; horas compensatorias en horas. Decimales con coma o punto. Las columnas que no incluyas no se modifican.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={template}>Descargar plantilla</Button>
        <label htmlFor="csv-saldos" className="sr-only">Archivo CSV de saldos</label>
        <input id="csv-saldos" ref={fileRef} type="file" accept=".csv,text/csv" className="min-h-[var(--target-min)]" onChange={() => setResult(null)} />
        <Button type="button" disabled={run.isPending} onClick={() => go(true)}>Vista previa</Button>
        {result?.dryRun && result.summary.errores === 0 && <Button type="button" disabled={run.isPending} onClick={() => go(false)}>Importar</Button>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && (
        <>
          <Alert tone={result.applied ? 'success' : result.summary.errores ? 'warning' : 'info'}>
            {result.applied ? 'Importación aplicada. ' : 'Vista previa (aún no se guarda nada). '}
            {result.summary.total} filas: {result.summary.validas} válidas ({result.summary.saldos} saldos), {result.summary.errores} con errores.
          </Alert>
          <DataTable
            caption="Resultado por fila"
            rows={result.rows}
            rowKey={(r) => String(r.line)}
            columns={[
              { header: 'Línea', cell: (r) => r.line },
              { header: 'RUN', cell: (r) => r.run },
              { header: 'Nombre', cell: (r) => r.fullName || '—' },
              { header: 'Saldos', cell: (r) => r.balances.map((b) => `${PERMIT_KIND_LABEL[b.kind]}: ${num(b.value)}`).join(' · ') || '—' },
              { header: 'Errores', cell: (r) => r.errors.join('; ') || '—' },
            ]}
          />
        </>
      )}
    </Card>
  );
}

function BalanceList() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const year = new Date().getFullYear();
  const q = useQuery({
    queryKey: ['personas-balances', query, page, year],
    queryFn: () => api<{ total: number; pageSize: number; data: { id: string; run: string; fullName: string; balances: Balance[] }[] }>(`/personas/balances?query=${encodeURIComponent(query)}&year=${year}&page=${page}`),
  });
  const cell = (b: Balance | undefined) => (b?.available == null ? '—' : `${num(b.available)} ${b.unit}`);
  return (
    <Card title={`Saldos disponibles ${year}`}>
      <FormField label="Buscar por nombre o RUN" type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
      {q.data && (
        <>
          <DataTable
            caption="Saldos por funcionario"
            rows={q.data.data}
            rowKey={(u) => u.id}
            columns={[
              { header: 'Funcionario/a', cell: (u) => u.fullName },
              { header: 'RUN', cell: (u) => u.run },
              { header: 'Feriado legal', cell: (u) => cell(u.balances.find((b) => b.kind === 'FERIADO_LEGAL')) },
              { header: 'Días administrativos', cell: (u) => cell(u.balances.find((b) => b.kind === 'PERMISO_ADMINISTRATIVO')) },
              { header: 'Horas compensatorias', cell: (u) => cell(u.balances.find((b) => b.kind === 'PERMISO_COMPENSATORIO')) },
            ]}
          />
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            {q.data.total} funcionarios · página {page}{' '}
            <button className="underline disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>{' · '}
            <button className="underline disabled:opacity-50" disabled={page * q.data.pageSize >= q.data.total} onClick={() => setPage(page + 1)}>Siguiente</button>
          </p>
        </>
      )}
    </Card>
  );
}

function Holidays() {
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['holidays', year], queryFn: () => api<{ date: string; name: string }[]>(`/personas/holidays?year=${year}`) });
  const save = useMutation({
    mutationFn: (items: { date: string; name: string }[]) => api('/personas/holidays', { method: 'PUT', json: { items } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Festivos guardados.' }); setText(''); qc.invalidateQueries({ queryKey: ['holidays'] }); },
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const remove = useMutation({
    mutationFn: (date: string) => api(`/personas/holidays/${date}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['holidays'] }),
    onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  /** Una línea por festivo: "AAAA-MM-DD;Nombre" o "DD-MM-AAAA;Nombre". */
  const parse = () => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [d, ...n] = l.split(/[;\t]/);
    const m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(d.trim());
    return { date: m ? `${m[3]}-${m[2]}-${m[1]}` : d.trim(), name: n.join(';').trim() || 'Festivo' };
  });
  return (
    <Card title="Festivos">
      <p className="mb-2 text-sm text-[var(--color-muted)]">Los festivos no cuentan como días hábiles en el feriado legal ni en los permisos de varios días.</p>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <SelectField label="Año" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1].map((o) => { const y = new Date().getFullYear() + o; return <option key={y} value={y}>{y}</option>; })}
          </SelectField>
          <DataTable
            caption={`Festivos ${year}`}
            rows={q.data ?? []}
            rowKey={(h) => h.date}
            columns={[
              { header: 'Fecha', cell: (h) => h.date.split('-').reverse().join('-') },
              { header: 'Nombre', cell: (h) => h.name },
              { header: '', cell: (h) => <button className="underline" aria-label={`Quitar ${h.name}`} onClick={() => remove.mutate(h.date)}>Quitar</button> },
            ]}
          />
        </div>
        <div>
          <TextAreaField label="Agregar festivos (uno por línea: fecha;nombre)" value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={`${year}-09-18;Independencia Nacional\n${year}-09-19;Glorias del Ejército`} />
          <Button type="button" disabled={!text.trim() || save.isPending} onClick={() => { setMsg(null); save.mutate(parse()); }}>Guardar festivos</Button>
        </div>
      </div>
    </Card>
  );
}

export function PersonasPage() {
  const [tab, setTab] = useState<Tab>('solicitudes');
  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas' }, { label: 'Administración' }]} />
      <PageTitle>Gestión de Personas</PageTitle>
      <div role="tablist" aria-label="Secciones" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
          <button
            key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`min-h-[var(--target-min)] rounded-[var(--radius)] border px-4 font-semibold ${tab === t ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white' : 'border-[var(--color-border)] bg-[var(--color-surface)]'}`}
          >{TAB_LABEL[t]}</button>
        ))}
      </div>
      {tab === 'solicitudes' && <Requests />}
      {tab === 'saldos' && <><BalanceImport /><BalanceList /></>}
      {tab === 'festivos' && <Holidays />}
    </>
  );
}
