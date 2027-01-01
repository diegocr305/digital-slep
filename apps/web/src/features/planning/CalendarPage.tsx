import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, EmptyState, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
/**
 * Calendario de actividades del equipo de Planificación. Muestra las actividades propias (reuniones, compromisos, plazos internos), los plazos de los
 * instrumentos que la plataforma ya conoce (CDC, PAL, etc.) y los feriados. Solo la administración de Planificación lo usa.
 */
export interface Activity { id: string; title: string; startDate: string; endDate: string; startTime: string | null; endTime: string | null; category: string; kind: string; status: string; responsible: string | null; place: string | null; notes: string | null; createdBy: string | null }
interface Auto { id: string; title: string; date: string; category: string; source: string; to: string }
interface Calendar { activities: Activity[]; automatic: Auto[]; holidays: { date: string; name: string }[] }
export const CATEGORY: Record<string, string> = { PMG: 'PMG', CDC: 'CDC', PAL: 'PAL', PEL: 'PEL', ADP_EE: 'ADP Directores EE', ADP_II: 'ADP II nivel', FH: 'FH', INTERNA: 'Gestión interna', OTROS: 'Otros' };
const COLOR: Record<string, string> = { PMG: '#0f766e', CDC: '#1d4ed8', PAL: '#7e22ce', PEL: '#15803d', ADP_EE: '#b45309', ADP_II: '#be185d', FH: '#475569', INTERNA: '#4b5563', OTROS: '#78716c' };
const KIND: Record<string, string> = { ACTIVIDAD: 'Actividad', REUNION: 'Reunión', PLAZO: 'Plazo', HITO: 'Hito' };
const STATUS: Record<string, string> = { PENDIENTE: 'Pendiente', EN_CURSO: 'En curso', COMPLETADA: 'Completada', CANCELADA: 'Cancelada' };
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const fmt = (s: string) => s.split('-').reverse().join('-');
const longDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; return `${DOW[wd]} ${d} de ${MONTHS[m - 1]}`; };
const todayIso = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
/** Celdas del mes desde el lunes anterior (o igual) al día 1 hasta el domingo posterior al último día. */
export function gridDays(y: number, m: number) {
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const total = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells = Math.ceil((lead + total) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => { const d = new Date(Date.UTC(y, m, 1 - lead + i)); return iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); });
}
const empty = (date: string) => ({ id: '', title: '', startDate: date, endDate: date, startTime: '', endTime: '', category: 'INTERNA', kind: 'ACTIVIDAD', status: 'PENDIENTE', responsible: '', place: '', notes: '' });
type Form = ReturnType<typeof empty>;
const covers = (a: Activity, day: string) => a.startDate <= day && a.endDate >= day;
export function CalendarPage() {
  const qc = useQueryClient();
  const today = todayIso();
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [view, setView] = useState<'mes' | 'agenda'>('mes');
  const [selected, setSelected] = useState(today);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [st, setSt] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const days = useMemo(() => gridDays(ym.y, ym.m), [ym]);
  const from = days[0], to = days[days.length - 1];
  const data = useQuery({ queryKey: ['planning', 'calendar', from, to], queryFn: () => api<Calendar>(`/planning/calendar?from=${from}&to=${to}`), retry: false });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['planning', 'calendar'] });
  const save = useMutation({
    mutationFn: (f: Form) => { const { id, ...b } = f; return id ? api<Activity>(`/planning/calendar/activities/${id}`, { method: 'PUT', json: b }) : api<Activity>('/planning/calendar/activities', { method: 'POST', json: b }); },
    onSuccess: () => { setForm(null); setNotice({ tone: 'success', text: 'Actividad guardada.' }); refresh(); },
    onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const setStatus = useMutation({
    mutationFn: (a: Activity) => api(`/planning/calendar/activities/${a.id}`, { method: 'PUT', json: { ...a, status: a.status === 'COMPLETADA' ? 'PENDIENTE' : 'COMPLETADA' } }),
    onSuccess: refresh, onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/planning/calendar/activities/${id}`, { method: 'DELETE' }),
    onSuccess: () => { setNotice({ tone: 'success', text: 'Actividad eliminada.' }); refresh(); }, onError: (e) => setNotice({ tone: 'danger', text: errorMessage(e) }),
  });
  const term = q.trim().toLowerCase();
  const acts = (data.data?.activities ?? []).filter((a) => (!cat || a.category === cat) && (!st || a.status === st) && (!term || `${a.title} ${a.responsible ?? ''}`.toLowerCase().includes(term)));
  const autos = (data.data?.automatic ?? []).filter((a) => (!cat || a.category === cat) && !st && (!term || a.title.toLowerCase().includes(term)));
  const holidays = new Map((data.data?.holidays ?? []).map((h) => [h.date, h.name]));
  const monthStart = iso(ym.y, ym.m, 1), monthEnd = iso(ym.y, ym.m, new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate());
  const inMonth = (a: Activity) => a.startDate <= monthEnd && a.endDate >= monthStart;
  const monthActs = acts.filter(inMonth);
  const stats = {
    month: monthActs.length,
    open: monthActs.filter((a) => a.status === 'PENDIENTE' || a.status === 'EN_CURSO').length,
    done: monthActs.filter((a) => a.status === 'COMPLETADA').length,
    late: (data.data?.activities ?? []).filter((a) => (a.status === 'PENDIENTE' || a.status === 'EN_CURSO') && a.endDate < today).length,
  };
  const go = (delta: number) => setYm(({ y, m }) => { const n = y * 12 + m + delta; return { y: Math.floor(n / 12), m: n % 12 }; });
  const dayActs = (d: string) => acts.filter((a) => covers(a, d));
  const dayAutos = (d: string) => autos.filter((a) => a.date === d);
  const edit = (a: Activity) => setForm({ ...a, startTime: a.startTime ?? '', endTime: a.endTime ?? '', responsible: a.responsible ?? '', place: a.place ?? '', notes: a.notes ?? '' });
  const agenda = [...new Set([...acts.filter(inMonth).map((a) => a.startDate < monthStart ? monthStart : a.startDate), ...autos.filter((a) => a.date >= monthStart && a.date <= monthEnd).map((a) => a.date), ...[...holidays.keys()].filter((d) => d >= monthStart && d <= monthEnd)])].sort();
  const set = (k: keyof Form, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Calendario de actividades' }]} />
      <PageTitle actions={<Button type="button" onClick={() => setForm(empty(selected))}>Nueva actividad</Button>}>Calendario de actividades</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">Organiza reuniones, hitos y compromisos del equipo. Los plazos de los instrumentos y los feriados aparecen solos.</p>
      {data.isError && <Alert tone="warning">{errorMessage(data.error)}</Alert>}
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Resumen del mes">
        {([['Actividades del mes', stats.month], ['Pendientes o en curso', stats.open], ['Completadas', stats.done], ['Plazos vencidos', stats.late]] as const).map(([l, v]) => (
          <div key={l} className="rounded border border-[var(--color-card-border)] bg-white p-3"><span className="block text-sm text-[var(--color-muted)]">{l}</span><span className="block text-3xl font-bold">{v}</span></div>
        ))}
      </div>
      {form && (
        <Card title={form.id ? 'Editar actividad' : 'Nueva actividad'}>
          <form className="grid gap-3 md:grid-cols-2" aria-label="Actividad" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
            <div className="md:col-span-2"><FormField label="Nombre de la actividad" value={form.title} maxLength={200} required onChange={(e) => set('title', e.target.value)} /></div>
            <FormField label="Fecha de inicio" type="date" value={form.startDate} required onChange={(e) => { set('startDate', e.target.value); if (form.endDate < e.target.value) set('endDate', e.target.value); }} />
            <FormField label="Fecha de término" type="date" value={form.endDate} min={form.startDate} required onChange={(e) => set('endDate', e.target.value)} />
            <FormField label="Hora de inicio (opcional)" type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} />
            <FormField label="Hora de término (opcional)" type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} />
            <SelectField label="Instrumento o categoría" value={form.category} onChange={(e) => set('category', e.target.value)}>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <SelectField label="Tipo de actividad" value={form.kind} onChange={(e) => set('kind', e.target.value)}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <SelectField label="Estado" value={form.status} onChange={(e) => set('status', e.target.value)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <FormField label="Responsable(s) (opcional)" value={form.responsible} maxLength={200} onChange={(e) => set('responsible', e.target.value)} />
            <div className="md:col-span-2"><FormField label="Lugar o enlace de reunión (opcional)" value={form.place} maxLength={300} onChange={(e) => set('place', e.target.value)} /></div>
            <div className="md:col-span-2"><TextAreaField label="Observaciones (opcional)" value={form.notes} maxLength={2000} onChange={(e) => set('notes', e.target.value)} /></div>
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit" icon="check" disabled={save.isPending}>Guardar actividad</Button>
              <Button type="button" variant="tertiary" icon={null} onClick={() => setForm(null)}>Cancelar</Button>
            </div>
          </form>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" icon="chevron_left" aria-label="Mes anterior" onClick={() => go(-1)}>{''}</Button>
            <h2 className="min-w-40 text-center text-xl font-bold" aria-live="polite">{MONTHS[ym.m][0].toUpperCase() + MONTHS[ym.m].slice(1)} de {ym.y}</h2>
            <Button type="button" variant="secondary" icon="chevron_right" aria-label="Mes siguiente" onClick={() => go(1)}>{''}</Button>
            <Button type="button" variant="tertiary" icon={null} onClick={() => { setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }); setSelected(today); }}>Hoy</Button>
            <div className="ml-auto flex gap-1" role="group" aria-label="Vista">
              <Button type="button" variant={view === 'mes' ? 'primary' : 'secondary'} icon={null} aria-pressed={view === 'mes'} onClick={() => setView('mes')}>Mes</Button>
              <Button type="button" variant={view === 'agenda' ? 'primary' : 'secondary'} icon={null} aria-pressed={view === 'agenda'} onClick={() => setView('agenda')}>Agenda</Button>
            </div>
          </div>
          <div className="mb-3 grid gap-2 md:grid-cols-3">
            <FormField label="Buscar actividad o responsable" value={q} onChange={(e) => setQ(e.target.value)} />
            <SelectField label="Instrumento" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Todos los instrumentos</option>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
            <SelectField label="Estado" value={st} onChange={(e) => setSt(e.target.value)}><option value="">Todos los estados</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
          </div>
          {view === 'mes' ? (
            <table className="w-full table-fixed border-collapse text-sm" aria-label={`Calendario de ${MONTHS[ym.m]} de ${ym.y}`}>
              <thead><tr>{DOW.map((d) => <th key={d} scope="col" className="border border-[var(--color-card-border)] p-1 text-center text-xs">{d}</th>)}</tr></thead>
              <tbody>
                {Array.from({ length: days.length / 7 }, (_, w) => (
                  <tr key={w}>
                    {days.slice(w * 7, w * 7 + 7).map((d) => {
                      const A = dayActs(d), P = dayAutos(d), H = holidays.get(d);
                      const out = Number(d.slice(5, 7)) - 1 !== ym.m;
                      const n = A.length + P.length;
                      return (
                        <td key={d} className={`h-24 border border-[var(--color-card-border)] align-top p-0 ${out ? 'bg-gray-50 text-gray-400' : ''} ${d === selected ? 'outline outline-2 -outline-offset-2 outline-[var(--color-primary)]' : ''}`}>
                          <button type="button" className="block h-full w-full p-1 text-left" aria-label={`${longDay(d)}${H ? `, feriado ${H}` : ''}${n ? `, ${n} ${n === 1 ? 'actividad' : 'actividades'}` : ''}`} aria-pressed={d === selected} onClick={() => setSelected(d)}>
                            <span className={`block text-xs font-semibold ${d === today ? 'inline-block rounded-full bg-[var(--color-primary)] px-1.5 text-white' : ''}`}>{Number(d.slice(8))}</span>
                            {H && <span className="block truncate rounded bg-red-100 px-1 text-xs text-red-800">{H}</span>}
                            {[...A.map((a) => ({ k: a.id, t: `${a.startTime ? `${a.startTime} ` : ''}${a.title}`, c: a.category, done: a.status === 'COMPLETADA' })), ...P.map((a) => ({ k: a.id, t: a.title, c: a.category, done: false }))].slice(0, 3).map((i) => (
                              <span key={i.k} className={`mt-0.5 block truncate border-l-4 bg-gray-50 px-1 text-xs ${i.done ? 'line-through opacity-60' : ''}`} style={{ borderColor: COLOR[i.c] }}>{i.t}</span>
                            ))}
                            {n > 3 && <span className="block text-xs text-[var(--color-muted)]">+{n - 3} más</span>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div aria-label="Agenda del mes">
              {!agenda.length && <EmptyState title="Sin actividades en este mes">Usa «Nueva actividad» para agregar una.</EmptyState>}
              {agenda.map((d) => (
                <div key={d} className="border-b border-[var(--color-card-border)] py-2">
                  <h3 className="font-semibold">{longDay(d)}</h3>
                  {holidays.get(d) && <p className="text-sm text-red-800">Feriado · {holidays.get(d)}</p>}
                  {dayActs(d).map((a) => <p key={a.id} className="text-sm"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: COLOR[a.category] }} />{a.startTime ? `${a.startTime} ` : ''}{a.title} · {CATEGORY[a.category]} · {STATUS[a.status]}</p>)}
                  {dayAutos(d).map((a) => <p key={a.id} className="text-sm"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: COLOR[a.category] }} />{a.title} · plazo del instrumento</p>)}
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 flex flex-wrap gap-3 text-xs">{Object.entries(CATEGORY).map(([k, v]) => <span key={k}><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: COLOR[k] }} />{v}</span>)}</p>
        </Card>
        <aside className="space-y-4" aria-label="Día seleccionado">
          <Card title={longDay(selected)}>
            {holidays.get(selected) && <Alert tone="info">Feriado: {holidays.get(selected)}</Alert>}
            {!dayActs(selected).length && !dayAutos(selected).length && <p className="text-sm text-[var(--color-muted)]">No hay actividades este día.</p>}
            <ul className="space-y-3">
              {dayActs(selected).map((a) => (
                <li key={a.id} className="border-l-4 pl-2 text-sm" style={{ borderColor: COLOR[a.category] }}>
                  <p className="text-xs text-[var(--color-muted)]">{CATEGORY[a.category]} · {KIND[a.kind]}</p>
                  <p className={`font-semibold ${a.status === 'COMPLETADA' ? 'line-through' : ''}`}>{a.title}</p>
                  <p>{a.startTime ? `${a.startTime}${a.endTime ? ` – ${a.endTime}` : ''} · ` : ''}{a.startDate !== a.endDate ? `${fmt(a.startDate)} al ${fmt(a.endDate)} · ` : ''}{STATUS[a.status]}</p>
                  {a.responsible && <p>Responsable: {a.responsible}</p>}
                  {a.place && <p>Lugar: {a.place}</p>}
                  {a.notes && <p className="text-[var(--color-muted)]">{a.notes}</p>}
                  <div className="mt-1 flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" icon={null} onClick={() => setStatus.mutate(a)}>{a.status === 'COMPLETADA' ? 'Marcar pendiente' : 'Marcar completada'}</Button>
                    <Button type="button" variant="secondary" icon="edit" aria-label={`Editar ${a.title}`} onClick={() => edit(a)}>Editar</Button>
                    <Button type="button" variant="danger" icon="delete" aria-label={`Eliminar ${a.title}`} onClick={() => { if (window.confirm(`¿Eliminar «${a.title}»?`)) remove.mutate(a.id); }}>Eliminar</Button>
                  </div>
                </li>
              ))}
              {dayAutos(selected).map((a) => (
                <li key={a.id} className="border-l-4 pl-2 text-sm" style={{ borderColor: COLOR[a.category] }}>
                  <p className="text-xs text-[var(--color-muted)]">{CATEGORY[a.category]} · plazo del instrumento</p>
                  <p className="font-semibold">{a.title}</p>
                  <Link className="text-[var(--color-primary)] underline" to={a.to}>Abrir en la plataforma</Link>
                </li>
              ))}
            </ul>
            <div className="mt-3"><Button type="button" variant="secondary" onClick={() => setForm(empty(selected))}>Agregar actividad este día</Button></div>
          </Card>
        </aside>
      </div>
    </>
  );
}