import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEGAL_MODULES, LEGAL_MODULE_LABEL, LEGAL_TYPES, LEGAL_TYPE_LABEL, LegalModule, LegalType, richToText, toRichHtml } from '@slep/shared';
import { useState, Suspense, lazy } from 'react';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, Tabs } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { PersonLite } from './legalTypes';
import { PersonPicker } from './PersonPicker';
const RichTextEditor = lazy(() => import('../../components/RichTextEditor').then((m) => ({ default: m.RichTextEditor })));

interface Member { id: string; run: string; fullName: string; position: string | null; email: string | null; admin: boolean; modules: LegalModule[] }
interface Overview { modules: { code: LegalModule; name: string; enabled: boolean; openCases: number }[]; team: Member[]; vars: { key: string; help: string }[] }
interface Template { id: string; code: string; name: string; folder: string | null; types: LegalType[]; body: string; version: number; active: boolean }
type Tab = 'equipo' | 'plantillas';

function ModuleChecks({ value, onChange }: { value: LegalModule[]; onChange: (v: LegalModule[]) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-4">
      <legend className="sr-only">Submódulos que verá</legend>
      {LEGAL_MODULES.map((m) => (
        <label key={m} className="flex items-center gap-2"><input type="checkbox" checked={value.includes(m)} onChange={(e) => onChange(e.target.checked ? [...value, m] : value.filter((x) => x !== m))} /> {LEGAL_MODULE_LABEL[m]}</label>
      ))}
    </fieldset>
  );
}

function MemberRow({ m, onDone, setError }: { m: Member; onDone: () => void; setError: (e: string) => void }) {
  const [mods, setMods] = useState<LegalModule[]>(m.modules);
  const same = mods.length === m.modules.length && mods.every((x) => m.modules.includes(x));
  const save = useMutation({ mutationFn: () => api(`/legal-admin/team/${m.id}`, { method: 'POST', json: { modules: mods } }), onSuccess: () => { setError(''); onDone(); }, onError: (e) => setError(errorMessage(e)) });
  const remove = useMutation({ mutationFn: () => api(`/legal-admin/team/${m.id}/remove`, { method: 'POST', json: {} }), onSuccess: () => { setError(''); onDone(); }, onError: (e) => setError(errorMessage(e)) });
  return (
    <div className="grid gap-2">
      <ModuleChecks value={mods} onChange={setMods} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={same || save.isPending} onClick={() => save.mutate()}>Guardar submódulos</Button>
        <Button type="button" variant="secondary" disabled={remove.isPending} onClick={() => { if (window.confirm(`¿Quitar a ${m.fullName} del equipo de Jurídica?`)) remove.mutate(); }}>Quitar del equipo</Button>
      </div>
    </div>
  );
}

function TeamTab({ ov, onDone }: { ov: Overview; onDone: () => void }) {
  const { me } = useMe();
  const [error, setError] = useState('');
  const [person, setPerson] = useState<PersonLite | null>(null);
  const [mods, setMods] = useState<LegalModule[]>(['juridica_sumarios']);
  const [admin, setAdmin] = useState(false);
  const toggle = useMutation({ mutationFn: (v: { code: string; enabled: boolean }) => api(`/legal-admin/modules/${v.code}`, { method: 'POST', json: { enabled: v.enabled } }), onSuccess: () => { setError(''); onDone(); }, onError: (e) => setError(errorMessage(e)) });
  const add = useMutation({ mutationFn: () => api('/legal-admin/team', { method: 'POST', json: { userId: person!.id, modules: mods, admin } }), onSuccess: () => { setError(''); setPerson(null); setAdmin(false); onDone(); }, onError: (e) => setError(errorMessage(e)) });
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      <Card title="Submódulos de Jurídica">
        <p className="mb-2 text-sm">Apagar un submódulo lo cierra para todas las personas. Cada persona del equipo ve solo los que le habilite abajo.</p>
        <DataTable<Overview['modules'][number]> caption="Submódulos" rows={ov.modules} rowKey={(m) => m.code} columns={[
          { header: 'Submódulo', cell: (m) => m.name }, { header: 'Expedientes abiertos', cell: (m) => m.openCases }, { header: 'Estado', cell: (m) => (m.enabled ? 'Encendido' : 'Apagado') },
          { header: 'Acciones', cell: (m) => <Button type="button" variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate({ code: m.code, enabled: !m.enabled })}>{m.enabled ? 'Apagar' : 'Encender'}</Button> },
        ]} />
      </Card>
      <Card title="Equipo de Jurídica">
        {!ov.team.length ? <EmptyState title="Sin equipo">Sume a las personas que trabajarán en Jurídica.</EmptyState> : (
          <DataTable<Member> caption="Equipo de Jurídica" rows={ov.team} rowKey={(m) => m.id} columns={[
            { header: 'Persona', cell: (m) => <><strong>{m.fullName}</strong><span className="block text-sm text-[var(--color-muted)]">{m.position ?? m.email ?? m.run}</span></> },
            { header: 'Perfil', cell: (m) => (m.admin ? 'Administra Jurídica' : 'Equipo de Jurídica') },
            { header: 'Submódulos que ve', cell: (m) => <MemberRow key={m.id + m.modules.join()} m={m} onDone={onDone} setError={setError} /> },
          ]} />
        )}
      </Card>
      <Card title="Sumar a una persona">
        <form className="grid gap-3" aria-label="Sumar al equipo" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <PersonPicker label="Persona" value={person} onPick={setPerson} />
          <ModuleChecks value={mods} onChange={setMods} />
          {me?.roles.includes('ADMIN_PLATAFORMA') && <label className="flex items-center gap-2"><input type="checkbox" checked={admin} onChange={(e) => setAdmin(e.target.checked)} /> También administra Jurídica (ve todos los expedientes y arma el equipo)</label>}
          <div><Button type="submit" disabled={!person || add.isPending}>Sumar al equipo</Button></div>
        </form>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Quien actúa como fiscal o actuario en un expediente no necesita estar aquí: al designarlo en el expediente recibe el acceso a ese submódulo.</p>
      </Card>
    </>
  );
}

function TemplateEditor({ t, vars, onDone }: { t: Template | null; vars: Overview['vars']; onDone: () => void }) {
  const [f, setF] = useState({ code: t?.code ?? '', name: t?.name ?? '', folder: t?.folder ?? '', types: (t?.types ?? ['SUMARIO']) as LegalType[], body: t ? toRichHtml(t.body) : '<p></p>', active: t?.active ?? true });
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => api(t ? `/legal-admin/templates/${t.id}` : '/legal-admin/templates', { method: 'POST', json: { ...(t ? {} : { code: f.code }), name: f.name, folder: f.folder || undefined, types: f.types, body: f.body, active: f.active } }),
    onSuccess: () => { setError(''); onDone(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <form className="mt-2 grid gap-3 rounded border border-[var(--color-border)] p-3" aria-label={t ? `Editar ${t.name}` : 'Nueva plantilla'} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="grid gap-3 md:grid-cols-3">
        {!t && <FormField label="Código (minúsculas y guion bajo)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} required />}
        <FormField label="Nombre" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={3} />
        <FormField label="Carpeta" value={f.folder} onChange={(e) => setF({ ...f, folder: e.target.value })} />
      </div>
      <fieldset className="flex flex-wrap gap-4"><legend className="text-sm font-semibold">Se ofrece en</legend>
        {LEGAL_TYPES.map((x) => <label key={x} className="flex items-center gap-2"><input type="checkbox" checked={f.types.includes(x)} onChange={(e) => setF({ ...f, types: e.target.checked ? [...f.types, x] : f.types.filter((y) => y !== x) })} /> {LEGAL_TYPE_LABEL[x]}</label>)}
      </fieldset>
      <Suspense fallback={<p role="status">Cargando el editor…</p>}><RichTextEditor label="Texto de la plantilla" value={f.body} onChange={(body) => setF((cur) => ({ ...cur, body }))} vars={vars} rows={16}
        hint="Dé formato al texto y use «Insertar dato…» para los datos que se completan solos desde el expediente." /></Suspense>
      <details><summary className="cursor-pointer text-sm font-semibold">Datos que se completan solos</summary>
        <ul className="mt-1 list-disc pl-5 text-sm">{vars.map((v) => <li key={v.key}><code>{`{{${v.key}}}`}</code>: {v.help}</li>)}</ul>
      </details>
      <label className="flex items-center gap-2"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Disponible para usar</label>
      <div><Button type="submit" disabled={save.isPending || f.name.trim().length < 3 || !f.types.length || richToText(f.body).length < 10 || (!t && f.code.length < 2)}>Guardar plantilla</Button></div>
    </form>
  );
}

function TemplatesTab({ vars }: { vars: Overview['vars'] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<string>('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const list = useQuery({ queryKey: ['legal-admin', 'templates'], queryFn: () => api<Template[]>('/legal-admin/templates') });
  const refresh = () => { setOpen(''); qc.invalidateQueries({ queryKey: ['legal-admin'] }); };
  const defaults = useMutation({
    mutationFn: () => api<{ created: number; total: number }>('/legal-admin/defaults', { method: 'POST', json: {} }),
    onSuccess: (r) => { setError(''); setDone(r.created ? `Se cargaron ${r.created} plantillas nuevas. Las que ya existían no se tocaron.` : 'Ya estaban todas las plantillas iniciales.'); refresh(); }, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      {error && <Alert tone="danger">{error}</Alert>}
      {done && <Alert tone="success" onClose={() => setDone('')}>{done}</Alert>}
      <Card title="Plantillas de documentos">
        <p className="mb-2 text-sm">Son una propuesta basada en los formatos del manual de sumarios (REX N.º 3494): Jurídica las revisa y las ajusta. Cada edición del texto sube la versión; los documentos ya generados no cambian.</p>
        <div className="mb-3 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={defaults.isPending} onClick={() => defaults.mutate()}>Cargar plantillas iniciales</Button>
          <Button type="button" onClick={() => setOpen(open === 'new' ? '' : 'new')}>Nueva plantilla</Button>
        </div>
        {open === 'new' && <TemplateEditor t={null} vars={vars} onDone={refresh} />}
        {list.data && !list.data.length && <EmptyState title="Sin plantillas">Cargue las plantillas iniciales para partir.</EmptyState>}
        {!!list.data?.length && (
          <DataTable<Template> caption="Plantillas" rows={list.data} rowKey={(t) => t.id} columns={[
            { header: 'Plantilla', cell: (t) => <><strong>{t.name}</strong><span className="block text-sm text-[var(--color-muted)]">{t.folder ?? 'General'} · versión {t.version}{t.active ? '' : ' · apagada'}</span></> },
            { header: 'Se ofrece en', cell: (t) => t.types.map((x) => LEGAL_TYPE_LABEL[x]).join(', ') },
            { header: 'Acciones', cell: (t) => <><Button type="button" variant="secondary" onClick={() => setOpen(open === t.id ? '' : t.id)}>{open === t.id ? 'Cerrar' : 'Editar'}</Button>{open === t.id && <TemplateEditor key={t.id + t.version} t={t} vars={vars} onDone={refresh} />}</> },
          ]} />
        )}
      </Card>
    </>
  );
}

/** Administrar Jurídica: equipo con su perfil genérico, submódulos habilitados por persona y plantillas. */
export function LegalAdminPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('equipo');
  const ov = useQuery({ queryKey: ['legal-admin', 'overview'], queryFn: () => api<Overview>('/legal-admin'), retry: false });
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Administrar Jurídica' }]} />
      <PageTitle>Administrar Jurídica</PageTitle>
      {ov.isError && <Alert tone="warning">No tiene acceso a esta sección.</Alert>}
      {ov.data && (
        <>
          <Tabs<Tab> label="Secciones" value={tab} onChange={setTab} tabs={[{ id: 'equipo', label: 'Equipo y submódulos' }, { id: 'plantillas', label: 'Plantillas' }]} />
          {tab === 'equipo' && <TeamTab ov={ov.data} onDone={() => qc.invalidateQueries({ queryKey: ['legal-admin'] })} />}
          {tab === 'plantillas' && <TemplatesTab vars={ov.data.vars} />}
        </>
      )}
    </>
  );
}
