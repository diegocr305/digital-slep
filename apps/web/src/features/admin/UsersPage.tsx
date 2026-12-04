import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES, ROLE_LABEL, RoleName, USER_CSV_COLUMNS } from '@slep/shared';
import { useRef, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, FormField, PageTitle, SelectField, StatusChip } from '../../components/ui';
import { ApiError, api, errorMessage, upload } from '../../lib/api';

interface AdminUser {
  id: string; run: string; fullName: string; email?: string | null; position?: string | null; unitName?: string | null;
  managerRun?: string | null; managerName?: string | null;
  roles: RoleName[]; active: boolean; source: string;
}
interface ImportResult {
  dryRun: boolean; applied: boolean;
  summary: { total: number; crear: number; actualizar: number; sin_cambios: number; errores: number };
  rows: { line: number; run: string; fullName: string; action: string; errors: string[] }[];
}
type FormState = { id?: string; run: string; fullName: string; email: string; position: string; unitName: string; managerRun: string; roles: RoleName[]; active: boolean };
const EMPTY: FormState = { run: '', fullName: '', email: '', position: '', unitName: '', managerRun: '', roles: ['FUNCIONARIO'], active: true };

function UserForm({ initial, onDone }: { initial: FormState; onDone: (msg: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<FormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const units = useQuery({ queryKey: ['org-units'], queryFn: () => api<{ id: string; name: string }[]>('/admin/org-units') });
  const save = useMutation({
    mutationFn: () => {
      const body = { fullName: f.fullName, email: f.email, position: f.position || undefined, unitName: f.unitName || undefined, managerRun: f.managerRun.trim(), roles: f.roles, active: f.active };
      return f.id ? api(`/admin/users/${f.id}`, { method: 'PATCH', json: body }) : api('/admin/users', { method: 'POST', json: { ...body, run: f.run } });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-users'] }); onDone(f.id ? 'Usuario actualizado.' : 'Usuario creado.'); },
    onError: (e) => setError(errorMessage(e)),
  });
  const toggleRole = (r: RoleName) => setF((s) => ({ ...s, roles: s.roles.includes(r) ? s.roles.filter((x) => x !== r) : [...s.roles, r] }));

  return (
    <Card title={f.id ? `Editar: ${initial.fullName}` : 'Nuevo usuario'}>
      <form onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate(); }}>
        <div className="grid gap-x-4 md:grid-cols-2">
          <FormField label="RUN" value={f.run} disabled={!!f.id} onChange={(e) => setF({ ...f, run: e.target.value })} hint={f.id ? 'El RUN no se modifica' : 'Ej.: 12.345.678-5'} required />
          <FormField label="Nombre completo" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} required />
          <FormField label="Correo institucional" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <FormField label="Cargo / Función" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} />
          <div>
            <FormField label="Subdirección / Área" list="org-units" value={f.unitName} onChange={(e) => setF({ ...f, unitName: e.target.value })} hint="Elige una existente o escribe una nueva" />
            <datalist id="org-units">{units.data?.map((u) => <option key={u.id} value={u.name} />)}</datalist>
          </div>
          <FormField label="RUN de la jefatura directa" value={f.managerRun} onChange={(e) => setF({ ...f, managerRun: e.target.value })} hint="A quién se derivan sus solicitudes y justificaciones. Vacío = sin jefatura" />
          <SelectField label="Estado" value={f.active ? 'si' : 'no'} onChange={(e) => setF({ ...f, active: e.target.value === 'si' })}>
            <option value="si">Activo (puede ingresar)</option>
            <option value="no">Inactivo (no puede ingresar)</option>
          </SelectField>
        </div>
        <fieldset className="mb-3">
          <legend className="mb-1 text-sm font-semibold text-[var(--color-ink)]">Roles</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {ROLES.map((r) => (
              <label key={r} className="flex min-h-[var(--target-min)] items-center gap-2">
                <input type="checkbox" checked={f.roles.includes(r)} onChange={() => toggleRole(r)} /> {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
        </fieldset>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>Guardar</Button>
          <Button type="button" variant="secondary" onClick={() => onDone('')}>Cancelar</Button>
        </div>
      </form>
    </Card>
  );
}

function CsvImport() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => upload<ImportResult>('/admin/users/import', fileRef.current!.files![0], `?dryRun=${dryRun}`),
    onSuccess: (r) => { setResult(r); if (r.applied) qc.invalidateQueries({ queryKey: ['admin-users'] }); },
    onError: (e) => {
      if (e instanceof ApiError && e.body.code === 'IMPORT_HAS_ERRORS') setResult({ ...(e.body as unknown as ImportResult), dryRun: false, applied: false });
      setError(errorMessage(e));
    },
  });
  const template = () => {
    const csv = `${USER_CSV_COLUMNS.join(';')}\r\n12.345.678-5;Nombre Apellido Apellido;nombre.apellido@slepvalparaiso.cl;Analista;Área de Tecnología e Informática;FUNCIONARIO;si;11.111.111-1\r\n`;
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'plantilla-usuarios-slep-digital.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const go = (dryRun: boolean) => {
    setError(null);
    if (!fileRef.current?.files?.[0]) return setError('Selecciona un archivo CSV.');
    if (!dryRun && !window.confirm('Se crearán y actualizarán los usuarios mostrados en la vista previa. ¿Continuar?')) return;
    run.mutate(dryRun);
  };

  return (
    <Card title="Carga masiva desde CSV">
      <p className="mb-2 text-sm text-[var(--color-muted)]">
        Columnas: <code>{USER_CSV_COLUMNS.join(';')}</code>. Separador ";" o ",". Varios roles se separan con "|" (ej. <code>JEFATURA|FUNCIONARIO</code>). <code>jefatura_run</code> es el RUN de la jefatura directa (puede estar más abajo en el mismo archivo); si la columna no viene, no se modifica.
        Roles válidos: {ROLES.join(', ')}. La carga es todo o nada: si una fila tiene error, no se importa ninguna.
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Button type="button" variant="secondary" onClick={template}>Descargar plantilla</Button>
        <label htmlFor="csv" className="sr-only">Archivo CSV</label>
        <input id="csv" ref={fileRef} type="file" accept=".csv,text/csv" className="min-h-[var(--target-min)]" onChange={() => setResult(null)} />
        <Button type="button" disabled={run.isPending} onClick={() => go(true)}>Vista previa</Button>
        {result?.dryRun && result.summary.errores === 0 && <Button type="button" disabled={run.isPending} onClick={() => go(false)}>Importar</Button>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {result && (
        <>
          <Alert tone={result.applied ? 'success' : result.summary.errores ? 'warning' : 'info'}>
            {result.applied ? 'Importación aplicada. ' : 'Vista previa (aún no se guarda nada). '}
            {result.summary.total} filas: {result.summary.crear} nuevas, {result.summary.actualizar} a actualizar, {result.summary.sin_cambios} sin cambios, {result.summary.errores} con errores.
          </Alert>
          <DataTable
            caption="Resultado por fila"
            rows={result.rows}
            rowKey={(r) => String(r.line)}
            columns={[
              { header: 'Línea', cell: (r) => r.line },
              { header: 'RUN', cell: (r) => r.run },
              { header: 'Nombre', cell: (r) => r.fullName },
              { header: 'Acción', cell: (r) => (r.action === 'error' ? <StatusChip status="ERROR" /> : r.action.replace('_', ' ')) },
              { header: 'Errores', cell: (r) => r.errors.join('; ') || '—' },
            ]}
          />
        </>
      )}
    </Card>
  );
}

export function UsersPage() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<FormState | null>(null);
  const [msg, setMsg] = useState('');
  const q = useQuery({
    queryKey: ['admin-users', query, active, page],
    queryFn: () => api<{ total: number; pageSize: number; data: AdminUser[] }>(`/admin/users?query=${encodeURIComponent(query)}&active=${active}&page=${page}`),
  });

  return (
    <>
      <Breadcrumb items={[{ label: 'Administración' }, { label: 'Usuarios' }]} />
      <PageTitle actions={!editing && <Button onClick={() => { setMsg(''); setEditing(EMPTY); }}>Nuevo usuario</Button>}>Usuarios habilitados</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Solo las personas registradas y activas pueden ingresar con ClaveÚnica. Los roles definen lo que cada una puede hacer.</p>
      {msg && <Alert tone="success">{msg}</Alert>}
      {editing && <UserForm key={editing.id ?? 'new'} initial={editing} onDone={(m) => { setEditing(null); setMsg(m); }} />}

      <Card>
        <div className="grid gap-x-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <FormField label="Buscar por nombre, RUN o correo" type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
          </div>
          <SelectField label="Estado" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}>
            <option value="">Todos</option>
            <option value="true">Activos</option>
            <option value="false">Inactivos</option>
          </SelectField>
        </div>
        {q.isError && <Alert tone="danger">{errorMessage(q.error)}</Alert>}
        {q.data && (
          <>
            <DataTable<AdminUser>
              caption="Usuarios"
              rows={q.data.data}
              rowKey={(u) => u.id}
              columns={[
                { header: 'Nombre', cell: (u) => u.fullName },
                { header: 'RUN', cell: (u) => u.run },
                { header: 'Unidad', cell: (u) => u.unitName ?? '—' },
                { header: 'Jefatura directa', cell: (u) => u.managerName ?? '—' },
                { header: 'Roles', cell: (u) => u.roles.map((r) => ROLE_LABEL[r]).join(', ') },
                { header: 'Estado', cell: (u) => (u.active ? 'Activo' : <StatusChip status="BAJA" />) },
                {
                  header: 'Acciones', cell: (u) => (
                    <button className="underline" aria-label={`Editar ${u.fullName}`} onClick={() => { setMsg(''); setEditing({ id: u.id, run: u.run, fullName: u.fullName, email: u.email ?? '', position: u.position ?? '', unitName: u.unitName ?? '', managerRun: u.managerRun ?? '', roles: u.roles, active: u.active }); window.scrollTo({ top: 0 }); }}>
                      Editar
                    </button>
                  ),
                },
              ]}
            />
            <p className="mt-2 text-sm text-[var(--color-muted)]">
              {q.data.total} usuarios · página {page}{' '}
              <button className="underline disabled:opacity-50" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>{' · '}
              <button className="underline disabled:opacity-50" disabled={page * q.data.pageSize >= q.data.total} onClick={() => setPage(page + 1)}>Siguiente</button>
            </p>
          </>
        )}
      </Card>

      <CsvImport />
    </>
  );
}
