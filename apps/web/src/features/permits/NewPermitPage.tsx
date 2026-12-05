import { useMutation, useQuery } from '@tanstack/react-query';
import { PERMIT_KINDS, PERMIT_KIND_LABEL, PERMIT_UNIT, PermitKind } from '@slep/shared';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { Chain, PreviewResult, dmy, num } from './types';

interface Form {
  kind: PermitKind; startDate: string; endDate: string; days: string; dayPart: '' | 'MANANA' | 'TARDE'; hours: string;
  startTime: string; endTime: string; reason: string; exceptionReason: string;
}
const EMPTY: Form = { kind: 'PERMISO_ADMINISTRATIVO', startDate: '', endDate: '', days: '1', dayPart: '', hours: '1', startTime: '', endTime: '', reason: '', exceptionReason: '' };
const dec = (s: string) => Number(s.replace(',', '.'));

/** Cuerpo para la API según el tipo; null mientras falten datos para calcular. */
export function buildBody(f: Form): Record<string, unknown> | null {
  if (!f.startDate) return null;
  const exc = f.exceptionReason.trim() || undefined;
  if (f.kind === 'FERIADO_LEGAL') return f.endDate ? { kind: f.kind, startDate: f.startDate, endDate: f.endDate, exceptionReason: exc } : null;
  if (f.kind === 'PERMISO_ADMINISTRATIVO') {
    const days = dec(f.days);
    return Number.isFinite(days) && days > 0 ? { kind: f.kind, startDate: f.startDate, days, dayPart: days === 0.5 && f.dayPart ? f.dayPart : undefined, reason: f.reason.trim() || 'Trámites personales', exceptionReason: exc } : null;
  }
  const hours = dec(f.hours);
  return Number.isFinite(hours) && hours > 0
    ? { kind: f.kind, startDate: f.startDate, hours, startTime: f.startTime || undefined, endTime: f.endTime || undefined, reason: f.reason.trim() || 'Motivos personales', exceptionReason: exc }
    : null;
}

export function NewPermitPage() {
  const nav = useNavigate();
  const [f, setF] = useState<Form>(EMPTY);
  const [debounced, setDebounced] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const body = useMemo(() => buildBody(f), [f]);
  useEffect(() => { const t = setTimeout(() => setDebounced(body), 350); return () => clearTimeout(t); }, [body]);

  const chain = useQuery({ queryKey: ['approval-chain'], queryFn: () => api<Chain>('/me/approval-chain') });
  const preview = useQuery({
    queryKey: ['permit-preview', debounced],
    queryFn: () => api<PreviewResult>('/permits/preview', { method: 'POST', json: debounced }),
    enabled: !!debounced, retry: false,
  });
  const create = useMutation({
    mutationFn: () => api<{ id: string }>('/permits', { method: 'POST', json: body, headers: { 'Idempotency-Key': crypto.randomUUID() } }),
    onSuccess: (r) => nav(`/permisos/${r.id}`),
    onError: (e) => setError(errorMessage(e)),
  });

  const r = preview.data;
  const unit = PERMIT_UNIT[f.kind];
  const needsException = r?.issues.some((i) => i.code === 'EXCEPCION') || r?.computed?.needsException;
  const blocking = r?.issues.filter((i) => i.code !== 'EXCEPCION' || f.exceptionReason.trim().length < 10) ?? [];
  const ready = !!body && !!r?.computed && !blocking.length && !create.isPending && !!chain.data?.manager;

  return (
    <>
      <Breadcrumb items={[{ label: 'Gestión de Personas' }, { label: 'Permisos', to: '/permisos' }, { label: 'Nueva solicitud' }]} />
      <PageTitle>Nueva solicitud</PageTitle>
      {chain.data && !chain.data.manager && <Alert tone="warning">No tienes una jefatura directa registrada: no puedes solicitar hasta que Gestión de Personas la registre.</Alert>}
      <form onSubmit={(e) => { e.preventDefault(); setError(null); create.mutate(); }}>
        <Card title="Tipo de solicitud">
          <div className="grid gap-x-4 md:grid-cols-2">
            <SelectField label="Tipo" value={f.kind} onChange={(e) => setF({ ...EMPTY, kind: e.target.value as PermitKind })}>
              {PERMIT_KINDS.map((k) => <option key={k} value={k}>{PERMIT_KIND_LABEL[k]}</option>)}
            </SelectField>
            <FormField label={f.kind === 'FERIADO_LEGAL' ? 'Desde' : 'A contar de'} type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} required />
            {f.kind === 'FERIADO_LEGAL' && <FormField label="Hasta" type="date" value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} required hint="Se cuentan solo los días hábiles (lunes a viernes, sin festivos)." />}
            {f.kind === 'PERMISO_ADMINISTRATIVO' && (
              <>
                <SelectField label="Cantidad de días" value={f.days} onChange={(e) => set('days', e.target.value)}>
                  {['0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6'].map((d) => <option key={d} value={d}>{num(Number(d))}</option>)}
                </SelectField>
                {f.days === '0.5' && (
                  <SelectField label="Medio día" value={f.dayPart} onChange={(e) => set('dayPart', e.target.value as Form['dayPart'])} required>
                    <option value="">Seleccione…</option>
                    <option value="MANANA">Mañana</option>
                    <option value="TARDE">Tarde</option>
                  </SelectField>
                )}
              </>
            )}
            {f.kind === 'PERMISO_COMPENSATORIO' && (
              <>
                <FormField label="Horas a compensar" inputMode="decimal" value={f.hours} onChange={(e) => set('hours', e.target.value)} hint="Múltiplos de 0,5" required />
                <FormField label="Horario: desde (opcional)" type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} />
                <FormField label="Horario: hasta (opcional)" type="time" value={f.endTime} onChange={(e) => set('endTime', e.target.value)} />
              </>
            )}
          </div>
          {f.kind !== 'FERIADO_LEGAL' && <FormField label="Motivo" value={f.reason} onChange={(e) => set('reason', e.target.value)} placeholder={f.kind === 'PERMISO_ADMINISTRATIVO' ? 'Trámites personales / familiares' : 'Motivos personales'} />}
        </Card>

        {r && (
          <Card title="Resumen calculado">
            {r.computed && (
              <p className="mb-2">
                <strong>{num(r.computed.amount)} {unit}</strong>
                {f.kind !== 'PERMISO_COMPENSATORIO' && <> · del {dmy(r.computed.startDate)} al {dmy(r.computed.endDate)}</>}
                {r.balance && <> · saldo disponible: {r.balance.available == null ? 'no informado por Gestión de Personas' : `${num(r.balance.available)} ${unit}`}
                  {r.balance.available != null && r.computed.amount <= r.balance.available && <> (quedarían {num(r.balance.available - r.computed.amount)})</>}</>}
              </p>
            )}
            {r.issues.filter((i) => i.code !== 'EXCEPCION').map((i) => <Alert key={i.code + i.message} tone="danger">{i.message}</Alert>)}
          </Card>
        )}

        {needsException && (
          <Card title="Solicitud excepcional">
            <Alert tone="warning">
              {f.kind === 'PERMISO_ADMINISTRATIVO' ? 'El Permiso Administrativo debe solicitarse con 48 horas de anticipación.' : 'La fecha de inicio ya pasó.'}
              {' '}Si corresponde una excepción, explica el motivo; lo verán quienes deben aprobar.
            </Alert>
            <TextAreaField label="Motivo de la excepción (mínimo 10 caracteres)" value={f.exceptionReason} onChange={(e) => set('exceptionReason', e.target.value)} maxLength={300} />
          </Card>
        )}

        <Card title="Quiénes firman">
          <ol className="list-decimal pl-5">
            <li>Tú (solicitante)</li>
            <li>Jefatura directa: <strong>{chain.data?.manager?.fullName ?? '—'}</strong></li>
            {chain.data?.responsible && chain.data.responsible.fullName !== chain.data.manager?.fullName && <li>Responsable del centro de responsabilidad: <strong>{chain.data.responsible.fullName}</strong></li>}
            <li>Gestión de Personas (registro y verificación de disponibilidad)</li>
          </ol>
        </Card>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" disabled={!ready}>Crear solicitud y revisar documento</Button>
          <Button type="button" variant="secondary" onClick={() => nav('/permisos')}>Cancelar</Button>
        </div>
        <p className="mt-2 text-sm text-[var(--color-muted)]">Al crearla se genera el documento; luego lo revisas y firmas para enviarlo a tu jefatura.</p>
      </form>
    </>
  );
}
