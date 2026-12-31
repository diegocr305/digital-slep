import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, EmptyState, FormField, SelectField, StatCard } from '../../../components/ui';
import { api, downloadPost, errorMessage } from '../../../lib/api';
import { STATUS_LABEL, fmtDate } from '../TicketsPage';
import { humanMinutes } from '../ticketTypes';

interface Case {
  id: string; code: string; externalId: string | null; source: string; title: string; category: string; status: string; priority: string;
  createdAt: string; firstResponseAt: string | null; resolvedAt: string | null; frMin: number | null; resMin: number | null; frWithin: boolean | null; resWithin: boolean | null;
}
interface Stats { n: number; resMeasured: number; resWithin: number; resPct: number | null; frMeasured: number; frWithin: number; frPct: number | null; avgResMin: number | null; medResMin: number | null; avgFrMin: number | null; medFrMin: number | null }
interface CasesResult { filter: { words: string[]; excluded: string[] }; cases: Case[]; truncated: boolean; summary: { filtered: Stats; global: Stats } }

const PRESETS: { label: string; words: string }[] = [
  { label: 'Internet y red', words: 'internet, red, wifi, wi-fi, ping, conexión, conexion, lenta, lento, velocidad, enlace' },
  { label: 'Cámaras', words: 'cámara, camara, cctv, dvr, nvr' },
  { label: 'Office y cuentas', words: 'office, microsoft, teams, outlook, word, excel, licencia' },
  { label: 'Acceso remoto', words: 'remoto, remota, anydesk, teamviewer, escritorio remoto' },
];
const pct = (v: number | null) => (v === null ? 'sin datos' : `${v} %`);
const mins = (v: number | null) => (v === null ? 'sin datos' : humanMinutes(v));
const avg = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null);
const median = (v: number[]) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
/** Mismo cálculo del servidor, sobre los casos que la persona dejó marcados. */
function statsOf(rows: Case[]): Stats {
  const res = rows.filter((r) => r.resWithin !== null); const fr = rows.filter((r) => r.frWithin !== null);
  const resMin = rows.map((r) => r.resMin).filter((x): x is number => x !== null); const frMin = rows.map((r) => r.frMin).filter((x): x is number => x !== null);
  const rw = res.filter((r) => r.resWithin).length; const fw = fr.filter((r) => r.frWithin).length;
  return { n: rows.length, resMeasured: res.length, resWithin: rw, resPct: res.length ? Math.round((rw / res.length) * 100) : null, frMeasured: fr.length, frWithin: fw, frPct: fr.length ? Math.round((fw / fr.length) * 100) : null, avgResMin: avg(resMin), medResMin: median(resMin), avgFrMin: avg(frMin), medFrMin: median(frMin) };
}
const within = (v: boolean | null) => (v === null ? '—' : v ? 'Cumple' : 'Fuera de plazo');

/**
 * Consulta de casos para un informe: se buscan tickets por palabras (en el asunto, la descripción o los mensajes), se marcan los que sirven de respaldo
 * y se ve su cumplimiento de plazos frente al total de la mesa. Se pueden copiar los números o descargar un Excel sin nombres de solicitantes.
 */
export function CasesTab({ queueId }: { queueId: string }) {
  const [words, setWords] = useState('');
  const [not, setNot] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('todas');
  const [sent, setSent] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const params = () => new URLSearchParams({ q: words, not, from, to, status, ...(queueId ? { queueId } : {}) });
  const q = useQuery({ queryKey: ['tickets', 'cases', sent], enabled: sent !== null, queryFn: () => api<CasesResult>(`/tickets/report/cases?${sent}`), retry: false });
  const data = q.data;
  useEffect(() => { setPicked(new Set((data?.cases ?? []).map((c) => c.id))); }, [data]);
  const chosen = useMemo(() => (data?.cases ?? []).filter((c) => picked.has(c.id)), [data, picked]);
  const sel = useMemo(() => statsOf(chosen), [chosen]);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const label = (c: Case) => (c.externalId ? `${c.code} (${c.externalId})` : c.code);
  const copy = async () => {
    try { await navigator.clipboard.writeText(chosen.map(label).join('\n')); setNotice({ tone: 'success', text: `${chosen.length} número(s) copiados. Pégalos en tu informe.` }); }
    catch { setNotice({ tone: 'danger', text: 'No fue posible copiar. Selecciona la columna de números y cópiala a mano.' }); }
  };
  const download = () => downloadPost('/api/v1/tickets/report/cases/export', { q: words, not, from, to, status, queueId: queueId || undefined, ids: chosen.map((c) => c.id) }, 'casos-mesa-de-ayuda.xlsx')
    .catch((e) => setNotice({ tone: 'danger', text: errorMessage(e) }));
  return (
    <>
      <Card title="Consulta de casos para el informe">
        <p className="mb-3 text-sm text-[var(--color-muted)]">
          Busca los tickets que mencionan alguna de las palabras (en el asunto, la descripción o los mensajes). La búsqueda no distingue mayúsculas, pero sí tildes: escribe las dos formas (cámara, camara).
          Después marca los casos que respaldas con tus medios de verificación.
        </p>
        <div className="mb-2 flex flex-wrap gap-2" aria-label="Palabras sugeridas">
          {PRESETS.map((p) => <Button key={p.label} type="button" variant="secondary" onClick={() => setWords(p.words)}>{p.label}</Button>)}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <FormField label="Palabras (separadas por coma)" value={words} onChange={(e) => setWords(e.target.value)} />
          <FormField label="Excluir si menciona (opcional)" value={not} onChange={(e) => setNot(e.target.value)} />
          <FormField label="Creados desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <FormField label="Creados hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <SelectField label="Estado" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="todas">Todos</option><option value="abiertas">Abiertos</option><option value="cerradas">Resueltos y cerrados</option>
          </SelectField>
        </div>
        <div className="mt-3"><Button type="button" disabled={!words.trim()} onClick={() => { setNotice(null); setSent(params().toString()); }}>Buscar casos</Button></div>
      </Card>
      {q.isError && <Alert tone="warning">{errorMessage(q.error)}</Alert>}
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {data && !data.cases.length && <EmptyState title="Sin casos">Ningún ticket menciona esas palabras en el período elegido.</EmptyState>}
      {data && data.cases.length > 0 && (
        <>
          {data.truncated && <Alert tone="info">Se muestran los primeros 1.500 casos. Acota las fechas para ver el resto.</Alert>}
          <div className="my-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Casos marcados" value={`${chosen.length} de ${data.cases.length}`} />
            <StatCard label="Cumplen resolución: marcados / total mesa" value={`${pct(sel.resPct)} / ${pct(data.summary.global.resPct)}`} />
            <StatCard label="Cumplen primera respuesta: marcados / total mesa" value={`${pct(sel.frPct)} / ${pct(data.summary.global.frPct)}`} />
            <StatCard label="Tiempo mediano de resolución (hábil): marcados / total" value={`${mins(sel.medResMin)} / ${mins(data.summary.global.medResMin)}`} />
          </div>
          <p className="mb-2 text-sm text-[var(--color-muted)]">
            Marcados: {sel.resWithin} de {sel.resMeasured} dentro del plazo de resolución y {sel.frWithin} de {sel.frMeasured} dentro del plazo de primera respuesta. Total de la mesa en el período: {data.summary.global.n} tickets
            ({data.summary.global.resWithin} de {data.summary.global.resMeasured} dentro del plazo). Los tickets abiertos o cancelados no se miden. Los tiempos son horas hábiles según el horario de la cola.
          </p>
          <div className="mb-3 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={!chosen.length} onClick={copy}>Copiar números</Button>
            <Button type="button" disabled={!chosen.length} onClick={download}>Descargar Excel</Button>
            <Button type="button" variant="secondary" onClick={() => setPicked(new Set(data.cases.map((c) => c.id)))}>Marcar todos</Button>
            <Button type="button" variant="secondary" onClick={() => setPicked(new Set())}>Desmarcar todos</Button>
          </div>
          <div className="overflow-x-auto">
            <table className="tabla w-full text-left text-sm">
              <caption className="sr-only">Casos encontrados</caption>
              <thead><tr><th scope="col"><span className="sr-only">Marcar</span></th><th scope="col">N.º de ticket</th><th scope="col">Asunto</th><th scope="col">Tipo</th><th scope="col">Estado</th><th scope="col">Creado</th><th scope="col">Hasta responder</th><th scope="col">Hasta resolver</th><th scope="col">Plazo resolución</th></tr></thead>
              <tbody>
                {data.cases.map((c) => (
                  <tr key={c.id}>
                    <td><input type="checkbox" aria-label={`Marcar ${label(c)}`} checked={picked.has(c.id)} onChange={() => toggle(c.id)} /></td>
                    <th scope="row" className="whitespace-nowrap font-normal"><strong>{c.code}</strong>{c.externalId && <><br /><span className="text-[var(--color-muted)]">{c.externalId}</span></>}</th>
                    <td className="[overflow-wrap:anywhere]">{c.title}</td>
                    <td>{c.category}</td>
                    <td>{STATUS_LABEL[c.status] ?? c.status}</td>
                    <td className="whitespace-nowrap">{fmtDate(c.createdAt)}</td>
                    <td className="whitespace-nowrap">{mins(c.frMin)}<br /><span className="text-xs text-[var(--color-muted)]">{within(c.frWithin)}</span></td>
                    <td className="whitespace-nowrap">{mins(c.resMin)}</td>
                    <td className={`whitespace-nowrap ${c.resWithin === false ? 'font-bold text-[var(--color-danger,#c62828)]' : ''}`}>{within(c.resWithin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
