import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage, postForm } from '../../lib/api';
import { PRIORITY_LABEL } from './TicketsPage';

interface Queue { id: string; code: string; name: string; description: string | null; categories: { id: string; name: string; priority: string; slaHours: number }[] }

export function NewTicketPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['tickets', 'catalog'], queryFn: () => api<Queue[]>('/tickets/catalog') });
  const [queueId, setQueueId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<string | null>(null);
  const queue = catalog.data?.find((q) => q.id === queueId);
  const category = queue?.categories.find((c) => c.id === categoryId);
  const send = useMutation({
    mutationFn: () => postForm<{ id: string; code: string }>('/tickets', { categoryId, title, description }, file),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['tickets'] }); nav(`/mesa-ayuda/${r.id}`); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Nueva solicitud' }]} />
      <PageTitle>Nueva solicitud</PageTitle>
      {catalog.data && !catalog.data.length && <Alert tone="warning">La mesa de ayuda aún no tiene áreas configuradas. Avise a la administración.</Alert>}
      <Card>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }} aria-label="Nueva solicitud">
          <SelectField label="¿A qué área necesitas escribir?" value={queueId} onChange={(e) => { setQueueId(e.target.value); setCategoryId(''); }} required>
            <option value="">Seleccione</option>{catalog.data?.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
          </SelectField>
          {queue?.description && <p className="text-sm text-[var(--color-muted)]">{queue.description}</p>}
          {queue && (
            <SelectField label="¿Qué necesitas?" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
              <option value="">Seleccione</option>{queue.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
          )}
          {category && <p className="text-sm text-[var(--color-muted)]">Prioridad {PRIORITY_LABEL[category.priority]?.toLowerCase()}. Plazo de atención: {category.slaHours} horas.</p>}
          <FormField label="Asunto" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={5} maxLength={150} />
          <TextAreaField label="Describe el problema o lo que necesitas" value={description} onChange={(e) => setDescription(e.target.value)} required minLength={10} />
          <FormField label="Adjunto (opcional: PDF, Office, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
          {error && <Alert tone="danger">{error}</Alert>}
          <div><Button type="submit" disabled={send.isPending || !categoryId}>Enviar solicitud</Button></div>
        </form>
      </Card>
    </>
  );
}
