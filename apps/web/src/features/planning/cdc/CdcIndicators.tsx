import { useState } from 'react';
import { Button, Card, EmptyState, LinkButton, StatCard } from '../../../components/ui';
import { downloadFile } from '../../../lib/api';
import { EtlUpload } from '../EtlUpload';
import type { Go } from './CdcPage';
import type { CdcCover, CdcItem } from './shared';

interface ImportRow { indicator: string; period: string; action: string; numerator: number | null; denominator: number | null }

/** 1. Listado de indicadores del convenio: dos accesos por indicador (reporte mensual y medios de verificación) y la ficha de cada uno. */
export function CdcIndicators({ cover, team, go, admin }: { cover: CdcCover; team: string; go: Go; admin: boolean }) {
  const [excel, setExcel] = useState(false);
  const [estado, setEstado] = useState<'BORRADOR' | 'VALIDADO'>('BORRADOR');
  const validated = estado === 'VALIDADO';
  const items = cover.items.filter((i) => !team || i.group === team);
  const open = (i: CdcItem, vista: string) => go({ ind: i.id, vista, desde: null });
  const canLoad = cover.items.some((i) => i.canReport);
  const totals = {
    months: items.reduce((k, i) => k + i.monthsSent, 0), due: items.reduce((k, i) => k + i.monthsDue, 0),
    pending: items.reduce((k, i) => k + i.media.pending, 0), observed: items.reduce((k, i) => k + i.media.observed + i.monthsReturned, 0),
  };
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Indicadores" value={items.length} />
        <StatCard label="Meses enviados" value={`${totals.months} de ${totals.due}`} />
        <StatCard label="Medios por cargar" value={totals.pending} />
        <StatCard label="Devueltos o con observaciones" value={totals.observed} />
      </div>
      <Card title="Indicadores del convenio">
        <div className="mb-3 flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/cdc/plans/${cover.id}/matrix`, `cdc-matriz-${cover.code}.xlsx`)}>Descargar matriz (Excel)</Button>
          {canLoad && <Button type="button" variant="secondary" aria-expanded={excel} onClick={() => setExcel((v) => !v)}>Cargar reportes desde Excel</Button>}
          {admin && <LinkButton to="/planificacion/cargar-catalogos" variant="secondary">Cargar catálogo (Excel)</LinkButton>}
        </div>
        {excel && (
          <div className="mb-4 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] p-3">
            <p className="mb-2 text-sm text-[var(--color-muted)]">
              Si ya llevas los meses en un Excel, descarga la plantilla, complétala (numerador, denominador y comentario) y súbela. Los meses quedan como borrador para que los revises y los envíes;
              no se modifican los meses ya enviados ni los futuros.
            </p>
            <div className="mb-3">
              <Button type="button" variant="secondary" onClick={() => downloadFile(`/api/v1/planning/cdc/plans/${cover.id}/report-template`, `cdc-carga-reportes-${cover.code}.xlsx`)}>Descargar plantilla de reportes</Button>
            </div>
            {cover.canAdmin && (
              <fieldset className="mb-3 rounded border border-[var(--color-card-border)] p-3">
                <legend className="px-1 text-sm font-bold">Estado con el que se cargan los meses (confírmalo antes de cargar)</legend>
                <label className="mr-4 block text-sm"><input type="radio" name="cdc-estado" checked={!validated} onChange={() => setEstado('BORRADOR')} /> Borrador: el equipo los revisa y los envía (lo habitual)</label>
                <label className="block text-sm"><input type="radio" name="cdc-estado" checked={validated} onChange={() => setEstado('VALIDADO')} /> Ya validados por Planificación (migración de meses anteriores ya revisados)</label>
              </fieldset>
            )}
            <EtlUpload<ImportRow>
              key={estado} query={validated ? '&estado=VALIDADO' : ''}
              endpoint={`/planning/cdc/plans/${cover.id}/report-import`} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" label="Libro de reportes (.xlsx)"
              hint="Primero se muestra una vista previa con los errores y los meses que se cargarían."
              confirmText={validated ? 'Los meses quedarán VALIDADOS (como si Planificación ya los hubiera revisado) y el equipo no podrá modificarlos. ¿Confirmas que estaban validados?' : 'Se guardarán los meses como borrador. ¿Continuar?'} invalidate={[['planning']]}
              summaryText={(s) => `${s.rows} mes(es): ${s.crear} nuevos y ${s.actualizar} por actualizar.`}
              rowKey={(r) => `${r.indicator}|${r.period}`}
              columns={[{ header: 'Indicador', cell: (r) => r.indicator }, { header: 'Mes', cell: (r) => r.period }, { header: 'Numerador', cell: (r) => r.numerator ?? '—' }, { header: 'Denominador', cell: (r) => r.denominator ?? '—' }, { header: 'Acción', cell: (r) => (validated ? 'Cargar como validado' : r.action === 'crear' ? 'Crear borrador' : 'Actualizar borrador') }]}
            />
          </div>
        )}
        {!items.length && <EmptyState title="Sin indicadores">No hay indicadores para el equipo elegido.</EmptyState>}
        <ul className="divide-y divide-[var(--color-card-border)]">
          {items.map((i) => (
            <li key={i.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-[16rem] flex-1">
                  <p className="text-sm font-bold text-[var(--color-muted)]">
                    {i.code} · <button type="button" className="font-bold text-[var(--color-primary)] underline" onClick={() => open(i, 'ficha')} aria-label={`Ficha del indicador ${i.code}`}>Ficha del indicador</button>
                  </p>
                  <p className="font-bold">{i.name}</p>
                  <p className="text-sm text-[var(--color-muted)]">
                    {i.goal ? `Meta anual: ${i.goal}` : 'Sin meta registrada'}{i.weight != null ? ` · Ponderación: ${i.weight} %` : ''}{i.group ? ` · ${i.group}` : ''}
                  </p>
                  <p className="mt-1 text-sm">
                    Meses enviados: <strong>{i.monthsSent} de {i.monthsDue}</strong>
                    {i.monthsReturned > 0 && <> · <strong className="text-[var(--color-danger,#c62828)]">{i.monthsReturned} devuelto(s)</strong></>}
                    {!!i.monthsLate && <> · <strong className="text-[var(--color-danger,#c62828)]">{i.monthsLate} atrasado(s)</strong></>}
                    {i.locked && <> · <strong>Edición bloqueada por Planificación</strong></>}
                    {' · '}Medios: {i.media.total === 0 ? 'sin medios' : `${i.media.validated} validados, ${i.media.pending} por cargar${i.media.observed ? `, ${i.media.observed} con observaciones` : ''}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => open(i, 'reporte')}>{i.canReport ? 'Cargar reporte mensual' : 'Ver reporte mensual'}</Button>
                  <Button type="button" variant="secondary" onClick={() => open(i, 'medios')}>{i.canReport ? 'Cargar medios de verificación' : 'Ver medios de verificación'}</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Planificación consulta los antecedentes sin editar el reporte original. El envío a revisión se hace desde el reporte mensual, mes por mes.</p>
      </Card>
    </>
  );
}
