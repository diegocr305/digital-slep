import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, EmptyState, PageTitle, SelectField } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { DynamicField } from './FormFields';
import { CatalogItem, fmtDate } from './types';

/** Elegir el trámite y completar su formulario. */
export function NewSolicitudPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['solicitudes', 'catalog'], queryFn: () => api<CatalogItem[]>('/solicitudes/catalog') });
  const schools = useQuery({ queryKey: ['tickets', 'schools'], queryFn: () => api<{ rbd: string; name: string }[]>('/tickets/schools'), retry: false });
  const [typeId, setTypeId] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ text: string; fields: Record<string, string> } | null>(null);
  const type = catalog.data?.find((c) => c.id === typeId);
  const send = useMutation({
    mutationFn: () => api<{ id: string }>('/solicitudes', { method: 'POST', json: { typeId, data: answers } }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['solicitudes'] }); nav(`/solicitudes/${r.id}`); },
    onError: (e) => setError({ text: errorMessage(e), fields: Object.fromEntries(((e instanceof ApiError ? (e.body.issues as { field: string; message: string }[] | undefined) : undefined) ?? []).map((i) => [i.field, i.message])) }),
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Solicitudes', to: '/solicitudes' }, { label: 'Nueva solicitud' }]} />
      <PageTitle>Nueva solicitud</PageTitle>
      {catalog.isError && <Alert tone="danger">{errorMessage(catalog.error)}</Alert>}
      {catalog.data && !catalog.data.length && <EmptyState title="No hay trámites disponibles">Cuando el Servicio habilite un trámite para usted, aparecerá aquí.</EmptyState>}
      {!!catalog.data?.length && (
        <Card>
          <SelectField label="Trámite" value={typeId} onChange={(e) => { setTypeId(e.target.value); setAnswers({}); setError(null); }}>
            <option value="">Seleccione</option>
            {catalog.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          {type && (
            <form onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }} aria-label={type.name}>
              {type.description && <p className="mb-3 text-[var(--color-muted)]">{type.description}</p>}
              <p className="mb-3 text-sm">Plazo de respuesta: {type.responseDays} días hábiles.</p>
              {!type.open && <Alert tone="warning">Este trámite solo se puede pedir en ciertos períodos.{type.nextOpenFrom ? ` El próximo comienza el ${fmtDate(type.nextOpenFrom)}.` : ''}</Alert>}
              {type.fields.map((f) => <DynamicField key={f.key} f={f} value={answers[f.key] ?? ''} onChange={(v) => setAnswers({ ...answers, [f.key]: v })} schools={schools.data ?? []} error={error?.fields[f.key]} />)}
              {error && <Alert tone="danger">{error.text}</Alert>}
              <Button type="submit" disabled={send.isPending || !type.open}>Enviar solicitud</Button>
            </form>
          )}
        </Card>
      )}
    </>
  );
}
