import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { isSchoolOnly } from '@slep/shared';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { ApiError, api, errorMessage, postForm } from '../../lib/api';
import { useMe } from '../auth/auth';
import { FieldDef, humanMinutes } from './ticketTypes';
import { useSchoolMe } from './SchoolPortalPage';
import { PRIORITY_LABEL } from './TicketsPage';

interface Category { id: string; name: string; priority: string; description: string | null; fields: FieldDef[]; autoReply: boolean; autoClose: boolean; slaHours: number; firstResponseMin: number | null; resolutionMin: number | null }
interface Queue { id: string; code: string; name: string; description: string | null; categories: Category[] }

/** Un campo del formulario de la categoría, según su tipo. */
function Field({ f, value, onChange, schools, error }: { f: FieldDef; value: string; onChange: (v: string) => void; schools: { rbd: string; name: string }[]; error?: string }) {
  const common = { label: f.label + (f.required ? '' : ' (opcional)'), hint: f.help, error, required: f.required, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  if (f.type === 'longtext') return <TextAreaField {...common} rows={5} />;
  if (f.type === 'select') return <SelectField {...common}><option value="">Seleccione</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</SelectField>;
  if (f.type === 'school') return <SelectField {...common}><option value="">Seleccione</option>{schools.map((s) => <option key={s.rbd} value={s.rbd}>{s.name} (RBD {s.rbd})</option>)}</SelectField>;
  return <FormField {...common} type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : 'text'} />;
}

export function NewTicketPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { me } = useMe();
  const catalog = useQuery({ queryKey: ['tickets', 'catalog'], queryFn: () => api<Queue[]>('/tickets/catalog') });
  const schools = useQuery({ queryKey: ['tickets', 'schools'], queryFn: () => api<{ rbd: string; name: string }[]>('/tickets/schools') });
  const school = useSchoolMe(isSchoolOnly(me?.roles ?? []));
  const needsContact = !!school.data && !school.data.person.confirmed;
  const [queueId, setQueueId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | undefined>();
  const [error, setError] = useState<{ text: string; fields: Record<string, string> } | null>(null);
  // Con una sola área no hace falta preguntar.
  useEffect(() => { if (catalog.data?.length === 1) setQueueId(catalog.data[0].id); }, [catalog.data]);
  const queue = catalog.data?.find((q) => q.id === queueId);
  const category = queue?.categories.find((c) => c.id === categoryId);
  const hasForm = !!category?.fields.length;
  // Los datos de la persona se sugieren en los campos que lo piden.
  useEffect(() => {
    if (!category || !me) return;
    setAnswers((cur) => {
      const next = { ...cur };
      for (const f of category.fields) if (f.prefill && next[f.key] === undefined) next[f.key] = f.prefill === 'nombre' ? me.fullName : f.prefill === 'rut' ? me.run : '';
      return next;
    });
  }, [category, me]);

  const send = useMutation({
    mutationFn: () => postForm<{ id: string; code: string; autoReplied: boolean }>('/tickets', { categoryId, title, description, data: JSON.stringify(answers) }, file),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['tickets'] }); nav(`/mesa-ayuda/${r.id}`); },
    onError: (e) => {
      const issues = e instanceof ApiError ? (e.body.issues as { field: string; message: string }[] | undefined) : undefined;
      setError({ text: errorMessage(e), fields: Object.fromEntries((issues ?? []).map((i) => [i.field, i.message])) });
    },
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Mesa de ayuda', to: '/mesa-ayuda' }, { label: 'Nueva solicitud' }]} />
      <PageTitle>Nueva solicitud</PageTitle>
      {catalog.data && !catalog.data.length && <Alert tone="warning">La mesa de ayuda aún no tiene áreas configuradas. Avise a la administración.</Alert>}
      {needsContact && <Alert tone="warning" title="Falta confirmar sus datos de contacto">Antes de enviar una solicitud indique su cargo y un teléfono. <Link className="underline" to="/establecimiento">Ir a «Mi establecimiento»</Link></Alert>}
      {school.data && <p className="mb-2 text-sm">Solicitud a nombre de <strong>{school.data.school.name}</strong> (RBD {school.data.school.rbd}).</p>}
      <Card>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); send.mutate(); }} aria-label="Nueva solicitud">
          {(catalog.data?.length ?? 0) > 1 && (
            <SelectField label="¿A qué área necesitas escribir?" value={queueId} onChange={(e) => { setQueueId(e.target.value); setCategoryId(''); }} required>
              <option value="">Seleccione</option>{catalog.data?.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
            </SelectField>
          )}
          {queue?.description && <p className="text-sm text-[var(--color-muted)]">{queue.name}: {queue.description}</p>}
          {queue && (
            <SelectField label="¿Qué necesitas?" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setAnswers({}); setError(null); }} required>
              <option value="">Seleccione</option>{queue.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </SelectField>
          )}
          {category?.description && <p className="text-sm">{category.description}</p>}
          {category && !category.autoReply && (
            <p className="text-sm text-[var(--color-muted)]">
              Prioridad {PRIORITY_LABEL[category.priority]?.toLowerCase()}.
              {category.firstResponseMin != null && <> Primera respuesta en {humanMinutes(category.firstResponseMin)} hábiles</>}
              {category.resolutionMin != null && <>, solución en {humanMinutes(category.resolutionMin)} hábiles</>}.
            </p>
          )}
          {category?.autoReply && <Alert tone="info">Esta solicitud se responde automáticamente apenas la envías{category.autoClose ? ' y se cierra' : ''}.</Alert>}
          {category?.fields.map((f) => <Field key={f.key} f={f} value={answers[f.key] ?? ''} onChange={(v) => setAnswers({ ...answers, [f.key]: v })} schools={schools.data ?? []} error={error?.fields[f.key]} />)}
          {category && (
            <>
              <FormField label={hasForm ? 'Asunto (opcional)' : 'Asunto'} value={title} onChange={(e) => setTitle(e.target.value)} required={!hasForm} minLength={hasForm ? undefined : 5} maxLength={150} />
              <TextAreaField label={hasForm ? 'Detalle adicional (opcional)' : 'Describe el problema o lo que necesitas'} value={description} onChange={(e) => setDescription(e.target.value)} required={!hasForm} minLength={hasForm ? undefined : 10} />
              <FormField label="Adjunto (opcional: PDF, Office, imagen; máx. 10 MB)" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0])} />
            </>
          )}
          {error && <Alert tone="danger">{error.text}</Alert>}
          <div><Button type="submit" disabled={send.isPending || !categoryId || needsContact}>Enviar solicitud</Button></div>
        </form>
      </Card>
    </>
  );
}
