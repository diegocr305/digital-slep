import { useQuery } from '@tanstack/react-query';
import { ReactElement, useEffect, useMemo, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, StatCard, Tabs } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

interface Unit { id: string; name: string; code: string | null; kind: string; parentId: string | null }
interface Person { id: string; name: string; position: string | null; active: boolean; managerId: string | null; unitId: string | null; isHead: boolean; hasEmail: boolean; isDirector: boolean; isSubdirector: boolean }
interface Chart { units: Unit[]; people: Person[]; stats: { people: number; active: number; inactive: number; withoutManager: number; inactiveWithTeam: number } }
interface Detail {
  id: string; name: string; run: string; email: string | null; position: string | null; active: boolean; unit: { id: string; name: string } | null; roles: string[];
  manager: { id: string; name: string } | null; responsible: { id: string; name: string } | null; route: { label: string; id: string | null; name: string }[];
  reports: { id: string; name: string; position: string | null; active: boolean }[]; notes: string[];
}
type Tab = 'jefatura' | 'unidad';
const UNIT_KIND: Record<string, string> = { DIRECCION: 'Dirección', SUBDIRECCION: 'Subdirección', AREA: 'Área', UNIDAD: 'Unidad' };
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Orden de un equipo: dirección, subdirecciones, jefaturas de unidad y después por nombre. */
const rank = (p: Person) => (p.isDirector ? 0 : p.isSubdirector ? 1 : p.isHead ? 2 : 3);
const byRank = (a: Person, b: Person) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es');

export function OrgChartPage() {
  const chart = useQuery({ queryKey: ['org', 'chart'], queryFn: () => api<Chart>('/personas/organigrama') });
  const [tab, setTab] = useState<Tab>('jefatura');
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [openUnits, setOpenUnits] = useState<Set<string>>(new Set());
  const detail = useQuery({ queryKey: ['org', 'person', selected], enabled: !!selected, queryFn: () => api<Detail>(`/personas/organigrama/people/${selected}`) });

  const model = useMemo(() => {
    const people = chart.data?.people ?? [];
    const byId = new Map(people.map((p) => [p.id, p]));
    const kids = new Map<string, Person[]>();
    for (const p of people) if (p.managerId && byId.has(p.managerId)) kids.set(p.managerId, [...(kids.get(p.managerId) ?? []), p]);
    for (const list of kids.values()) list.sort(byRank);
    // Una persona inactiva se muestra si se piden los inactivos o si todavía tiene gente activa a su cargo.
    const hasActiveBelow = (id: string, seen = new Set<string>()): boolean => !seen.has(id) && (seen.add(id), (kids.get(id) ?? []).some((c) => c.active || hasActiveBelow(c.id, seen)));
    const visible = (p: Person) => p.active || showInactive || hasActiveBelow(p.id);
    return { people, byId, kids, visible };
  }, [chart.data, showInactive]);

  const roots = useMemo(() => {
    const rs = model.people.filter((p) => (!p.managerId || !model.byId.has(p.managerId)) && model.visible(p)).sort(byRank);
    return { main: rs.filter((p) => p.isDirector), orphans: rs.filter((p) => !p.isDirector) };
  }, [model]);

  useEffect(() => { if (chart.data) setOpen(new Set(roots.main.map((p) => p.id))); }, [chart.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const term = norm(q.trim());
  const searching = term.length >= 2;
  const unitName = useMemo(() => new Map((chart.data?.units ?? []).map((u) => [u.id, u.name])), [chart.data]);
  // Con búsqueda: coincidencias y todos sus ancestros.
  const keep = useMemo(() => {
    if (!searching) return null;
    const set = new Set<string>();
    for (const p of model.people) {
      if (!model.visible(p)) continue;
      if (norm(`${p.name} ${p.position ?? ''} ${p.unitId ? unitName.get(p.unitId) ?? '' : ''}`).includes(term)) {
        let cur: Person | undefined = p;
        const seen = new Set<string>();
        while (cur && !seen.has(cur.id)) { seen.add(cur.id); set.add(cur.id); cur = cur.managerId ? model.byId.get(cur.managerId) : undefined; }
      }
    }
    return set;
  }, [searching, term, model, unitName]);

  const chainTag = (id: string): string | null => {
    const d = detail.data;
    if (!d || !selected) return null;
    if (d.manager?.id === id) return `Jefatura directa de ${d.name.split(' ')[0]}`;
    if (d.responsible?.id === id) return `Responsable del centro de ${d.name.split(' ')[0]}`;
    return null;
  };
  /** Abre la rama hasta la persona y la selecciona. */
  const reveal = (id: string) => {
    setSelected(id);
    setTab('jefatura');
    setQ('');
    setOpen((cur) => {
      const next = new Set(cur);
      let p = model.byId.get(id)?.managerId ? model.byId.get(model.byId.get(id)!.managerId!) : undefined;
      const seen = new Set<string>();
      while (p && !seen.has(p.id)) { seen.add(p.id); next.add(p.id); p = p.managerId ? model.byId.get(p.managerId) : undefined; }
      return next;
    });
    setTimeout(() => document.getElementById(`persona-${id}`)?.scrollIntoView?.({ block: 'center' }), 50);
  };
  const toggle = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };
  const allWithTeam = () => model.people.filter((p) => (model.kids.get(p.id) ?? []).length).map((p) => p.id);

  const renderNode = (p: Person): ReactElement => {
    const kidsAll = (model.kids.get(p.id) ?? []).filter((c) => model.visible(c) && (!keep || keep.has(c.id)));
    const isOpen = !!keep || open.has(p.id);
    const tag = chainTag(p.id);
    const sel = selected === p.id;
    return (
      <li key={p.id}>
        <div className="flex items-start gap-1 py-0.5">
          {kidsAll.length > 0 ? (
            <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Contraer' : 'Expandir'} el equipo de ${p.name}`} disabled={!!keep} className="mt-1 h-8 w-8 shrink-0 rounded border bg-white text-sm" onClick={() => setOpen(toggle(open, p.id))}>
              {isOpen ? '−' : '+'}
            </button>
          ) : <span className="w-8 shrink-0" aria-hidden="true" />}
          <button
            type="button" id={`persona-${p.id}`} aria-pressed={sel} onClick={() => setSelected(p.id)}
            className={`min-w-0 flex-1 rounded border px-3 py-1.5 text-left ${sel ? 'border-[var(--color-primary)] bg-[#e3f2fd]' : tag ? 'border-[var(--color-primary)] bg-[#f4f9ff]' : 'border-[var(--color-border)] bg-white'} ${p.active ? '' : 'opacity-70'}`}
          >
            <span className="block font-semibold">{p.name}{!p.active && <span className="ml-2 rounded-full bg-[#e0e0e0] px-2 text-xs font-bold">Inactivo/a</span>}</span>
            <span className="block text-sm text-[var(--color-muted)]">{p.position ?? 'Sin cargo registrado'}{kidsAll.length > 0 && ` · ${kidsAll.length} a cargo`}</span>
            {tag && <span className="mt-0.5 block text-sm font-bold text-[var(--color-primary)]">{tag}</span>}
          </button>
        </div>
        {isOpen && kidsAll.length > 0 && <ul className="ml-4 border-l-2 border-[#c9d3e6] pl-3">{kidsAll.map(renderNode)}</ul>}
      </li>
    );
  }

  // Vista por unidad
  const unitTree = useMemo(() => {
    const units = chart.data?.units ?? [];
    const kids = new Map<string | null, Unit[]>();
    for (const u of units) kids.set(u.parentId, [...(kids.get(u.parentId) ?? []), u]);
    const members = new Map<string, Person[]>();
    for (const p of model.people) if (p.unitId && model.visible(p)) members.set(p.unitId, [...(members.get(p.unitId) ?? []), p]);
    for (const l of members.values()) l.sort((a, b) => Number(b.isHead) - Number(a.isHead) || byRank(a, b));
    return { kids, members };
  }, [chart.data, model]);
  const countUnder = (id: string): number => (unitTree.members.get(id)?.length ?? 0) + (unitTree.kids.get(id) ?? []).reduce((n, u) => n + countUnder(u.id), 0);
  const renderUnit = (u: Unit): ReactElement | null => {
    const subs = unitTree.kids.get(u.id) ?? [];
    const ms = (unitTree.members.get(u.id) ?? []).filter((p) => !keep || keep.has(p.id));
    const isOpen = !!keep || openUnits.has(u.id);
    if (keep && !ms.length && !subs.some((s) => countUnder(s.id) > 0)) return null;
    return (
      <li key={u.id}>
        <div className="flex items-start gap-1 py-0.5">
          <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Contraer' : 'Expandir'} ${u.name}`} disabled={!!keep} className="mt-1 h-8 w-8 shrink-0 rounded border bg-white text-sm" onClick={() => setOpenUnits(toggle(openUnits, u.id))}>{isOpen ? '−' : '+'}</button>
          <div className="min-w-0 flex-1 rounded border border-[var(--color-border)] bg-[#f4f6fa] px-3 py-1.5">
            <span className="block font-semibold">{u.name}</span>
            <span className="block text-sm text-[var(--color-muted)]">{UNIT_KIND[u.kind] ?? u.kind} · {countUnder(u.id)} persona(s)</span>
          </div>
        </div>
        {isOpen && (
          <ul className="ml-4 border-l-2 border-[#c9d3e6] pl-3">
            {subs.map(renderUnit)}
            {ms.map((p) => (
              <li key={p.id} className="py-0.5">
                <button type="button" aria-pressed={selected === p.id} onClick={() => setSelected(p.id)} className={`ml-9 w-[calc(100%-2.25rem)] rounded border px-3 py-1 text-left ${selected === p.id ? 'border-[var(--color-primary)] bg-[#e3f2fd]' : 'border-[var(--color-border)] bg-white'} ${p.active ? '' : 'opacity-70'}`}>
                  <span className="font-semibold">{p.name}</span>{p.isHead && <span className="ml-2 text-xs font-bold text-[var(--color-primary)]">Jefatura de la unidad</span>}{!p.active && <span className="ml-2 text-xs font-bold">Inactivo/a</span>}
                  <span className="block text-sm text-[var(--color-muted)]">{p.position ?? 'Sin cargo registrado'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  }
  const noUnit = model.people.filter((p) => !p.unitId && model.visible(p) && (!keep || keep.has(p.id)));

  const s = chart.data?.stats;
  const d = detail.data;
  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas', to: '/personas' }, { label: 'Organigrama' }]} />
      <PageTitle>Organigrama</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Así se conectan hoy las jefaturas, las unidades y las personas, tal como las cargó el organigrama. Elige a una persona para ver quién aprueba sus solicitudes y quién está a su cargo.
        Es solo de lectura: los cambios se hacen cargando el organigrama.
      </p>
      {chart.isError && <Alert tone="warning">{errorMessage(chart.error)}</Alert>}
      {s && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Personas activas" value={s.active} />
          <StatCard label="Personas inactivas" value={s.inactive} />
          <StatCard label="Activas sin jefatura registrada" value={s.withoutManager} />
          <StatCard label="Inactivas con gente a su cargo" value={s.inactiveWithTeam} />
        </div>
      )}
      {s && (s.withoutManager > 0 || s.inactiveWithTeam > 0) && (
        <Alert tone="warning" title="Conviene revisar">
          {s.withoutManager > 0 && <span className="block">{s.withoutManager} persona(s) activa(s) no tienen jefatura registrada: no pueden enviar solicitudes que requieran visación (aparecen al final, en «Sin jefatura registrada»).</span>}
          {s.inactiveWithTeam > 0 && <span className="block">{s.inactiveWithTeam} persona(s) inactiva(s) todavía tienen gente activa a su cargo (sus solicitudes suben a la siguiente jefatura activa). Se muestran aunque no pidas los inactivos.</span>}
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <Card>
            <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <FormField label="Buscar por nombre, cargo o unidad" value={q} onChange={(e) => setQ(e.target.value)} />
              <label className="flex items-center gap-2 pb-2"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar personas inactivas</label>
            </div>
            {searching && keep && <p className="mt-2 text-sm text-[var(--color-muted)]">{[...keep].filter((id) => { const p = model.byId.get(id); return p && norm(`${p.name} ${p.position ?? ''} ${p.unitId ? unitName.get(p.unitId) ?? '' : ''}`).includes(term); }).length} coincidencia(s). Las ramas se muestran abiertas.</p>}
            {searching && keep && keep.size === 0 && <EmptyState title="Nadie coincide con la búsqueda" />}
          </Card>
          <Tabs<Tab> label="Forma de ver el organigrama" value={tab} onChange={setTab} tabs={[{ id: 'jefatura', label: 'Por jefatura' }, { id: 'unidad', label: 'Por unidad' }]} />
          {tab === 'jefatura' && (
            <Card title="Quién depende de quién">
              {!searching && (
                <div className="mb-3 flex gap-2">
                  <Button type="button" variant="secondary" onClick={() => setOpen(new Set(allWithTeam()))}>Expandir todo</Button>
                  <Button type="button" variant="secondary" onClick={() => setOpen(new Set(roots.main.map((p) => p.id)))}>Contraer</Button>
                </div>
              )}
              <ul aria-label="Organigrama por jefatura">
                {roots.main.filter((p) => !keep || keep.has(p.id)).map(renderNode)}
              </ul>
              {roots.orphans.filter((p) => !keep || keep.has(p.id)).length > 0 && (
                <>
                  <h3 className="mb-1 mt-4 font-bold">Sin jefatura registrada</h3>
                  <ul aria-label="Personas sin jefatura registrada">{roots.orphans.filter((p) => !keep || keep.has(p.id)).map(renderNode)}</ul>
                </>
              )}
              {chart.data && roots.main.length === 0 && roots.orphans.length === 0 && <EmptyState title="Aún no hay organigrama cargado">Cárgalo en «Cargar organigrama».</EmptyState>}
            </Card>
          )}
          {tab === 'unidad' && (
            <Card title="Unidades y quiénes las integran">
              {!searching && (
                <div className="mb-3 flex gap-2">
                  <Button type="button" variant="secondary" onClick={() => setOpenUnits(new Set((chart.data?.units ?? []).map((u) => u.id)))}>Expandir todo</Button>
                  <Button type="button" variant="secondary" onClick={() => setOpenUnits(new Set())}>Contraer</Button>
                </div>
              )}
              <ul aria-label="Organigrama por unidad">{(unitTree.kids.get(null) ?? []).map(renderUnit)}</ul>
              {noUnit.length > 0 && (
                <>
                  <h3 className="mb-1 mt-4 font-bold">Sin unidad registrada</h3>
                  <ul>{noUnit.map((p) => <li key={p.id} className="py-0.5"><button type="button" onClick={() => setSelected(p.id)} className="w-full rounded border border-[var(--color-border)] bg-white px-3 py-1 text-left"><span className="font-semibold">{p.name}</span><span className="block text-sm text-[var(--color-muted)]">{p.position ?? 'Sin cargo registrado'}</span></button></li>)}</ul>
                </>
              )}
            </Card>
          )}
        </div>
        <aside aria-label="Ficha de la persona" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <Card title="Ficha de la persona">
            {!selected && <EmptyState title="Elige a una persona">Haz clic en un nombre del organigrama.</EmptyState>}
            {selected && detail.isError && <Alert tone="danger">{errorMessage(detail.error)}</Alert>}
            {d && (
              <>
                <h3 className="mb-2 break-words text-lg font-bold [overflow-wrap:anywhere]">{d.name}</h3>
                {/* Una sola columna y corte de palabras largas: los correos y los nombres de unidad no deben invadir otros campos. */}
                <dl className="grid grid-cols-1 gap-y-2">
                  {([['Cargo', d.position], ['Unidad', d.unit?.name ?? null], ['Estado', d.active ? 'Activo/a' : 'Inactivo/a'], ['RUN', d.run], ['Correo', d.email ?? 'Sin correo registrado'], ['Perfiles', d.roles.join(', ') || null]] as [string, string | null][]).map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-sm text-[var(--color-muted)]">{k}</dt>
                      <dd className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{v || '—'}</dd>
                    </div>
                  ))}
                </dl>
                {d.notes.length > 0 && <div className="mt-3"><Alert tone="warning" title="Revisar">{<ul className="list-disc pl-5">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>}</Alert></div>}
                <h4 className="mb-1 mt-4 font-bold">Quién aprueba sus solicitudes</h4>
                <ol className="list-decimal pl-5 text-sm [overflow-wrap:anywhere]">
                  {d.route.map((r) => (
                    <li key={r.label}>
                      <strong>{r.label}:</strong>{' '}
                      {r.id ? <button type="button" className="underline" onClick={() => reveal(r.id!)}>{r.name}</button> : r.name}
                    </li>
                  ))}
                </ol>
                {d.route.length === 1 && <p className="mt-1 text-sm text-[var(--color-muted)]">No hay jefatura registrada: la ruta queda incompleta.</p>}
                <h4 className="mb-1 mt-4 font-bold">Su equipo directo ({d.reports.length})</h4>
                {d.reports.length === 0 ? <p className="text-sm text-[var(--color-muted)]">No tiene personas a su cargo.</p> : (
                  <ul className="text-sm">
                    {d.reports.map((r) => (
                      <li key={r.id}><button type="button" className="underline" onClick={() => reveal(r.id)}>{r.name}</button>{!r.active && ' (inactivo/a)'}<span className="block text-[var(--color-muted)]">{r.position}</span></li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
