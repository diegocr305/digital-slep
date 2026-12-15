import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Button, Card, FormField, SelectField, TextAreaField } from '../../../components/ui';
import { api, errorMessage, postForm } from '../../../lib/api';
import { AdpMatriz } from './AdpMatriz';
import { Cover } from './types';

interface MediaRow { indicatorId: string; code: string; name: string; years: { year: number; names: string[] }[] }

/** Documentos y medios de verificación del convenio (solo administración de Planificación). */
export function AdpAdmin({ cover, onChanged }: { cover: Cover; onChanged: () => void }) {
  const qc = useQueryClient();
  const [number, setNumber] = useState('');
  const [date, setDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [ind, setInd] = useState('');
  const [year, setYear] = useState(String(cover.year));
  const [text, setText] = useState('');
  const media = useQuery({ queryKey: ['adp2', cover.id, 'media'], queryFn: () => api<MediaRow[]>(`/planning/adp-ii/plans/${cover.id}/media`) });
  const row = media.data?.find((m) => m.indicatorId === ind) ?? media.data?.[0];
  useEffect(() => { if (!ind && media.data?.[0]) setInd(media.data[0].indicatorId); }, [media.data, ind]);
  useEffect(() => { setText(row?.years.find((y) => y.year === Number(year))?.names.join('\n') ?? ''); }, [row?.indicatorId, year, media.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rex = useMutation({
    mutationFn: () => postForm(`/planning/adp-ii/plans/${cover.id}/rex`, { number, date }, file ?? undefined),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Resolución guardada.' }); setFile(null); qc.invalidateQueries({ queryKey: ['adp2'] }); onChanged(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  const save = useMutation({
    mutationFn: () => api(`/planning/adp-ii/plans/${cover.id}/media`, { method: 'POST', json: { indicatorId: row!.indicatorId, year: Number(year), names: text.split('\n').map((s) => s.trim()).filter(Boolean) } }),
    onSuccess: () => { setMsg({ tone: 'success', text: 'Medios de verificación guardados. Los que ya tenían archivos se conservan.' }); qc.invalidateQueries({ queryKey: ['adp2'] }); onChanged(); }, onError: (e) => setMsg({ tone: 'danger', text: errorMessage(e) }),
  });
  return (
    <div className="grid gap-4">
      {msg && <Alert tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Alert>}
      <AdpMatriz onChanged={onChanged} />
      <Card title="Resolución exenta (REX) del convenio">
        <p className="mb-2 text-sm text-[var(--color-muted)]">{cover.rex ? `Registrada: ${cover.rex.number}${cover.rex.date ? ` del ${cover.rex.date.split('-').reverse().join('-')}` : ''}${cover.rex.hasFile ? ' (con archivo)' : ' (sin archivo)'}.` : 'Todavía no hay resolución registrada.'}</p>
        <form className="grid gap-2 md:grid-cols-4" aria-label="Cargar la resolución" onSubmit={(e) => { e.preventDefault(); setMsg(null); rex.mutate(); }}>
          <FormField label="Número de la REX" value={number} onChange={(e) => setNumber(e.target.value)} />
          <FormField label="Fecha de la REX" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <FormField label="PDF de la resolución" type="file" accept=".pdf,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="self-end pb-4"><Button type="submit" disabled={rex.isPending || !number.trim() || !date || !file}>Guardar resolución</Button></div>
        </form>
      </Card>
      <Card title="Medios de verificación por indicador y año">
        <p className="mb-2 text-sm text-[var(--color-muted)]">Una línea por medio, con su denominación literal. Los medios que ya tienen archivos no se borran: quedan desactivados.</p>
        {media.data && row && (
          <form aria-label="Editar los medios de verificación" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
            <div className="grid gap-2 md:grid-cols-2">
              <SelectField label="Indicador" value={row.indicatorId} onChange={(e) => setInd(e.target.value)}>{media.data.map((m) => <option key={m.indicatorId} value={m.indicatorId}>{m.code} · {m.name.slice(0, 70)}</option>)}</SelectField>
              <SelectField label="Año de gestión" value={year} onChange={(e) => setYear(e.target.value)}>{cover.years.map((y) => <option key={y.year} value={y.year}>Año {y.year}</option>)}</SelectField>
            </div>
            <TextAreaField label="Medios de verificación" value={text} onChange={(e) => setText(e.target.value)} rows={5} />
            <Button type="submit" disabled={save.isPending}>Guardar medios</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
