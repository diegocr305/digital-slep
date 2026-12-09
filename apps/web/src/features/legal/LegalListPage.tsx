import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LEGAL_MODULE_LABEL, LEGAL_REGIMES, LEGAL_REGIME_LABEL, LEGAL_TYPES, LEGAL_TYPE_LABEL, LEGAL_MODULE_OF_TYPE, LegalModule, LegalType } from '@slep/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, DataTable, EmptyState, FormField, PageTitle, SelectField, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { ListItem, Listing, PersonLite, STATE_TONE, fmtDate } from './legalTypes';
import { PersonPicker } from './PersonPicker';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const HELP: Record<LegalModule, string> = {
  juridica_sumarios: 'Expedientes reservados de sumarios administrativos e investigaciones sumarias: citaciones, actas, plazos en días hábiles y entrega del expediente.',
  juridica_recursos: 'Descargos y recursos administrativos: recepción, plazos, respuesta y los documentos de cada caso.',
  juridica_judicial: 'Escritos, oficios e informes para procesos judiciales, con versiones y plazos.',
};

function NewCase({ module, types, onCreated }: { module: LegalModule; types: LegalType[]; onCreated: (id: string) => void }) {
  const [type, setType] = useState<LegalType>(types[0]);
  const [regime, setRegime] = useState('');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [rexNumber, setRexNumber] = useState('');
  const [rexDate, setRexDate] = useState(today());
  const [externalRef, setExternalRef] = useState('');
  const [lead, setLead] = useState<PersonLite | null>(null);
  const [actuario, setActuario] = useState<PersonLite | null>(null);
  const [abogado, setAbogado] = useState<PersonLite | null>(null);
  const [error, setError] = useState('');
  const sumario = type === 'SUMARIO' || type === 'INVESTIGACION_SUMARIA';
  const save = useMutation({
    mutationFn: () => api<{ id: string }>('/legal/cases', { method: 'POST', json: {
      type, regime: sumario ? regime : undefined, title, subject, rexNumber, rexDate: rexDate || undefined, externalRef,
      fiscalId: sumario ? lead?.id : undefined, actuarioId: sumario ? actuario?.id : undefined, abogadoId: abogado?.id,
    } }),
    onSuccess: (r) => { setError(''); onCreated(r.id); },
    onError: (e) => setError(errorMessage(e)),
  });
  const ready = title.trim().length >= 5 && (!sumario || !!regime);
  return (
    <Card title="Nuevo expediente">
      <p className="mb-3 text-sm">{HELP[module]} Todo expediente es reservado: solo lo ve quien tiene una calidad asignada y quienes administran Jurídica.</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <form className="grid gap-3" aria-label="Nuevo expediente" onSubmit={(e) => { e.preventDefault(); setError(''); save.mutate(); }}>
        <div className="grid gap-3 md:grid-cols-3">
          {types.length > 1 && <SelectField label="Tipo de procedimiento" value={type} onChange={(e) => setType(e.target.value as LegalType)}>{types.map((t) => <option key={t} value={t}>{LEGAL_TYPE_LABEL[t]}</option>)}</SelectField>}
          {sumario && (
            <SelectField label="Régimen" value={regime} onChange={(e) => setRegime(e.target.value)} required hint="Define las reglas y plazos aplicables.">
              <option value="">Seleccione</option>{LEGAL_REGIMES.map((r) => <option key={r} value={r}>{LEGAL_REGIME_LABEL[r]}</option>)}
            </SelectField>
          )}
          <FormField label="N.º de la resolución de inicio" value={rexNumber} onChange={(e) => setRexNumber(e.target.value)} maxLength={40} />
          <FormField label="Fecha de la resolución" type="date" value={rexDate} max={today()} onChange={(e) => setRexDate(e.target.value)} hint="Desde esta fecha corre el primer plazo." />
          <FormField label="Referencia en otro sistema (ZeCeroPapel)" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} maxLength={80} />
        </div>
        <FormField label="Título o materia" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={5} maxLength={200} hint="Evite nombres de personas: el título aparece en las listas." />
        <TextAreaField label="Hechos o antecedentes (reservado, opcional)" value={subject} onChange={(e) => setSubject(e.target.value)} rows={3} maxLength={4000} />
        <div className="grid gap-3 md:grid-cols-3">
          {sumario && <PersonPicker label={type === 'SUMARIO' ? 'Fiscal (opcional)' : 'Investigador/a (opcional)'} value={lead} onPick={setLead} />}
          {sumario && <PersonPicker label="Actuario/a (opcional)" value={actuario} onPick={setActuario} />}
          <PersonPicker label="Abogado/a responsable (opcional)" value={abogado} onPick={setAbogado} hint="Si no elige, queda a su nombre." />
        </div>
        <div><Button type="submit" disabled={!ready || save.isPending}>Abrir expediente</Button></div>
      </form>
    </Card>
  );
}

/** Lista de expedientes de un submódulo de Jurídica. */
export function LegalListPage({ module }: { module: LegalModule }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [status, setStatus] = useState('abiertos');
  const [query, setQuery] = useState('');
  const [showNew, setShowNew] = useState(false);
  const list = useQuery({ queryKey: ['legal', 'cases', module, status, query], queryFn: () => api<Listing>(`/legal/cases?module=${module}&status=${status}&query=${encodeURIComponent(query)}`), retry: false });
  const types = LEGAL_TYPES.filter((t) => LEGAL_MODULE_OF_TYPE[t] === module);
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: LEGAL_MODULE_LABEL[module] }]} />
      <PageTitle actions={list.data?.canCreate ? <Button type="button" onClick={() => setShowNew(!showNew)}>{showNew ? 'Cerrar' : 'Nuevo expediente'}</Button> : undefined}>{LEGAL_MODULE_LABEL[module]}</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">{HELP[module]}</p>
      {list.isError && <Alert tone="warning">No tiene acceso a esta sección.</Alert>}
      {showNew && list.data?.canCreate && <NewCase module={module} types={types} onCreated={(id) => { qc.invalidateQueries({ queryKey: ['legal'] }); nav(`/juridica/expedientes/${id}`); }} />}
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <SelectField label="Mostrar" value={status} onChange={(e) => setStatus(e.target.value)}><option value="abiertos">Abiertos</option><option value="cerrados">Cerrados</option><option value="todos">Todos</option></SelectField>
          <FormField label="Buscar por código, título o resolución" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {list.isLoading && <p role="status">Cargando…</p>}
        {list.data && !list.data.items.length && <EmptyState title="Sin expedientes">Aún no tiene expedientes en este submódulo.</EmptyState>}
        {!!list.data?.items.length && (
          <DataTable<ListItem> caption="Expedientes" rows={list.data.items} rowKey={(i) => i.id} columns={[
            { header: 'Expediente', cell: (i) => <><Link className="font-semibold underline" to={`/juridica/expedientes/${i.id}`}>{i.code}</Link><span className="block text-sm text-[var(--color-muted)]">{i.typeLabel}{i.regime ? ` · ${i.regime}` : ''}</span></> },
            { header: 'Materia', cell: (i) => <>{i.title}{i.rexNumber && <span className="block text-sm text-[var(--color-muted)]">Resolución N.º {i.rexNumber}</span>}</> },
            { header: 'Etapa', cell: (i) => (i.closedAt ? 'Cerrado' : i.stageLabel) },
            { header: 'Próximo plazo', cell: (i) => (i.next ? <span className={`rounded px-2 py-0.5 text-sm ${STATE_TONE[i.next.state] ?? ''}`}>{i.next.label}: {fmtDate(i.next.dueDate)} ({i.next.stateLabel})</span> : '—') },
            { header: 'Equipo', cell: (i) => (i.team.length ? i.team.map((t) => `${t.name} (${t.roleLabel})`).join(', ') : '—') },
          ]} />
        )}
      </Card>
    </>
  );
}
