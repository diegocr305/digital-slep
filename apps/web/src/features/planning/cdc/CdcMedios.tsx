import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Button, Card, StatusChip } from '../../../components/ui';
import { api, downloadFile, errorMessage, postForm } from '../../../lib/api';
import type { Go } from './CdcPage';
import { type CdcDelivery, type CdcItem, type CdcMediaView, PERIODICITY, fmtDate, fmtSize, monthLabel } from './shared';

/**
 * 3B. Medios de verificación comprometidos del indicador: cada medio con su periodicidad, su plazo y su estado, y uno o varios archivos por medio y plazo.
 * Los archivos se guardan al elegirlos; reemplazar crea una versión nueva y conserva las anteriores. No duplica el reporte mensual.
 */
export function CdcMedios({ planId, item, go, onFicha }: { planId: string; item: CdcItem; go: Go; onFicha: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['planning', 'cdc', planId, 'media', item.id], queryFn: () => api<CdcMediaView>(`/planning/cdc/plans/${planId}/indicators/${item.id}/media`) });
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const upload = useMutation({
    mutationFn: async (a: { code: string; due: string; files: File[]; replaceSlot?: string }) => {
      for (const f of a.files) await postForm(`/planning/cdc/plans/${planId}/indicators/${item.id}/media/files`, { mediumCode: a.code, due: a.due, replaceSlot: a.replaceSlot }, f);
      return a.files.length;
    },
    onSuccess: (n) => { setNotice({ tone: 'success', text: n === 1 ? 'Archivo guardado.' : `${n} archivos guardados.` }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc', planId] }); },
    onError: (e) => { setNotice({ tone: 'danger', text: errorMessage(e) }); void qc.invalidateQueries({ queryKey: ['planning', 'cdc', planId] }); },
  });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  if (!q.data) return <p role="status">Cargando…</p>;
  const v = q.data;
  return (
    <Card title="Medios de verificación comprometidos">
      <p className="text-sm font-bold text-[var(--color-muted)]">{v.indicator.code} · <button type="button" className="font-bold text-[var(--color-primary)] underline" onClick={onFicha}>Ficha del indicador</button></p>
      <h2 className="text-lg font-bold">{v.indicator.name}</h2>
      <p className="mb-3 text-sm text-[var(--color-muted)]">Varios medios por indicador · plazos independientes · uno o más archivos por medio (hasta {v.maxFiles}; PDF, Word, Excel, PowerPoint, PNG o JPG, {v.maxFileMb ?? 10} MB cada uno). Puedes cargarlos antes de su plazo, por ejemplo un borrador para que Planificación lo revise; su falta no impide enviar el reporte del mes{v.closingDate ? `. Los antecedentes se pueden completar hasta el ${fmtDate(v.closingDate)}` : ''}.</p>
      {!v.canReport && <Alert tone="info">Tienes acceso de consulta a este indicador. Los archivos los carga el equipo responsable.</Alert>}
      {v.locked && <Alert tone="warning" title="Edición bloqueada por Planificación">{v.lockNote ? `${v.lockNote}. ` : ''}Planificación está revisando este indicador; la carga se habilitará cuando haya observaciones por corregir.</Alert>}
      {notice && <Alert tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {v.medios.length === 0 && <Alert tone="info">El convenio no registra medios de verificación para este indicador.</Alert>}
      {v.medios.map((m) => (
        <section key={m.code} className="mb-4 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] p-3" aria-label={`${m.code} ${m.name}`}>
          <h3 className="font-bold">{m.code}. {m.name}</h3>
          <p className="mb-2 text-sm text-[var(--color-muted)]">Periodicidad: {PERIODICITY[m.periodicity] ?? m.periodicity}{m.notes ? ` · ${m.notes}` : ''}</p>
          {m.deliveries.length === 0 && <p className="text-sm">Este medio no tiene plazos definidos. Planificación debe agregarlos en la hoja «Medios» del catálogo.</p>}
          {m.deliveries.map((d) => <Delivery key={d.due} d={d} max={v.maxFiles} busy={upload.isPending} code={m.code} onUpload={(files, replaceSlot) => upload.mutate({ code: m.code, due: d.due, files, replaceSlot })} />)}
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => go({ vista: null, ind: null })}>Volver a indicadores</Button>
        <Button type="button" variant="secondary" onClick={() => go({ vista: 'reporte' })}>Cargar reporte mensual</Button>
      </div>
    </Card>
  );
}

function Delivery({ d, max, busy, code, onUpload }: { d: CdcDelivery; max: number; busy: boolean; code: string; onUpload: (files: File[], replaceSlot?: string) => void }) {
  const add = useRef<HTMLInputElement>(null);
  const [replace, setReplace] = useState<string | null>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const current = d.files.filter((f) => f.current);
  const older = (slot: string) => d.files.filter((f) => f.slot === slot && !f.current);
  return (
    <div className="mb-3 border-t border-[var(--color-card-border)] pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><strong>Entrega: {monthLabel(d.due)}</strong> <span className="text-sm text-[var(--color-muted)]">(plazo {fmtDate(d.due)})</span> <StatusChip status={`CDC_${d.state}`} /></p>
        {d.canUpload && (
          <>
            <Button type="button" disabled={busy || current.length >= max} onClick={() => add.current?.click()}>{current.length ? 'Adjuntar más' : 'Seleccionar archivos'}</Button>
            <input ref={add} type="file" multiple hidden aria-label={`Archivos de ${code} ${monthLabel(d.due)}`} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg"
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onUpload(files); }} />
            <input ref={replaceRef} type="file" hidden aria-label={`Reemplazar archivo de ${code}`} accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && replace) onUpload([f], replace); setReplace(null); }} />
          </>
        )}
      </div>
      {d.state === 'NO_EXIGIBLE' && <p className="text-sm text-[var(--color-muted)]">Próxima entrega: {monthLabel(d.due)}. Aún no es exigible; puedes adelantar la carga (por ejemplo un borrador).</p>}
      {d.state === 'OBSERVADO' && d.reviewNote && <Alert tone="warning" title="Observación de Planificación">{d.reviewNote}{d.cureDeadline ? ` Plazo de subsanación: ${fmtDate(d.cureDeadline)}.` : ''} Carga el archivo corregido o complementario.</Alert>}
      {d.state === 'VALIDADO' && <p className="text-sm text-[var(--color-muted)]">Medio validado por Planificación. Para cambiarlo, Planificación debe reabrirlo.</p>}
      {current.length === 0 && d.state !== 'NO_EXIGIBLE' && <p className="text-sm text-[var(--color-muted)]">Ningún archivo adjunto.</p>}
      <ul>
        {current.map((f) => (
          <li key={f.id} className="py-1 text-sm">
            <span className="font-bold">{f.name}</span> <span className="text-[var(--color-muted)]">· versión {f.version} · {fmtSize(f.size)} · {fmtDate(f.createdAt)}</span>{' '}
            <button type="button" className="text-[var(--color-primary)] underline" onClick={() => downloadFile(`/api/v1/planning/cdc/files/${f.id}`, f.name)}>Ver archivo</button>
            {d.canUpload && <> · <button type="button" className="text-[var(--color-primary)] underline" disabled={busy} onClick={() => { setReplace(f.slot); replaceRef.current?.click(); }}>Reemplazar</button></>}
            {older(f.slot).length > 0 && (
              <details className="ml-4">
                <summary className="cursor-pointer text-[var(--color-muted)]">{older(f.slot).length} versión(es) anterior(es)</summary>
                <ul>{older(f.slot).map((o) => (
                  <li key={o.id}>{o.name} · versión {o.version} · {fmtDate(o.createdAt)} <button type="button" className="text-[var(--color-primary)] underline" onClick={() => downloadFile(`/api/v1/planning/cdc/files/${o.id}`, o.name)}>Ver</button></li>
                ))}</ul>
              </details>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
