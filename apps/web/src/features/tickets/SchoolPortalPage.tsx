import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, FormField, GreetingCard, LinkButton, PageTitle, QuickAccess, SelectField, TextAreaField } from '../../components/ui';
import { useNavItems } from '../../app/nav';
import { api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { TECH_LABEL } from './ticketTypes';

export interface SchoolMe {
  person: { fullName: string; run: string; email: string | null; roleLabel: string; phone: string | null; confirmed: boolean };
  school: { rbd: string; name: string; address: string | null; colleagues: number };
  techProfile: Record<string, string | number | undefined>;
  techUpdatedAt: string | null;
  roleLabels: string[];
}
export const useSchoolMe = (enabled = true) => useQuery({ queryKey: ['school-portal'], queryFn: () => api<SchoolMe>('/school-portal'), retry: false, enabled });

const CONECTIVIDAD = ['Fibra óptica', 'Cobre o ADSL', 'Radioenlace', 'Satelital', 'Sin conexión', 'No lo sé'];

/** Portada del personal de establecimientos: lo que pueden hacer y, si falta, confirmar sus datos. */
export function SchoolHome() {
  const { me } = useMe();
  const nav = useNavItems(me, false);
  const s = useSchoolMe();
  const tickets = useQuery({ queryKey: ['tickets', 'summary'], queryFn: () => api<{ waitingOnMe: number }>('/tickets/summary'), retry: false });
  return (
    <>
      <GreetingCard title={`Hola, ${me?.fullName}`}>{s.data ? s.data.school.name : 'SLEP Valparaíso'}</GreetingCard>
      {s.isError && <Alert tone="warning">Su cuenta aún no está asociada a un establecimiento. Escriba a TI para que la vinculen.</Alert>}
      {s.data && !s.data.person.confirmed && (
        <Alert tone="info" title="Confirme sus datos de contacto">
          Antes de enviar su primera solicitud, indique su cargo y un teléfono. Así TI sabe a quién llamar. <Link className="underline" to="/establecimiento">Ir a «Mi establecimiento»</Link>
        </Alert>
      )}
      {!!tickets.data?.waitingOnMe && (
        <Alert tone="warning">Tiene {tickets.data.waitingOnMe} solicitud(es) que esperan su respuesta o confirmación. <Link className="underline" to="/mesa-ayuda">Abrir la mesa de ayuda</Link></Alert>
      )}
      <QuickAccess items={nav.quick} />
      <div className="mt-4"><LinkButton to="/mesa-ayuda/nueva">Pedir ayuda a TI</LinkButton></div>
    </>
  );
}

function ContactCard({ d }: { d: SchoolMe }) {
  const qc = useQueryClient();
  const [roleLabel, setRoleLabel] = useState(d.person.roleLabel);
  const [phone, setPhone] = useState(d.person.phone ?? '');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const labels = d.roleLabels.includes(roleLabel) ? d.roleLabels : [...d.roleLabels, roleLabel];
  const save = useMutation({
    mutationFn: () => api('/school-portal/contact', { method: 'POST', json: { roleLabel, phone } }),
    onSuccess: () => { setError(''); setSaved(true); qc.invalidateQueries({ queryKey: ['school-portal'] }); }, onError: (e) => { setSaved(false); setError(errorMessage(e)); },
  });
  return (
    <Card title="Sus datos de contacto">
      <dl className="mb-3 grid gap-2 text-sm md:grid-cols-3">
        <div><dt className="font-semibold">Nombre</dt><dd>{d.person.fullName}</dd></div>
        <div><dt className="font-semibold">Correo</dt><dd className="break-words">{d.person.email ?? 'Sin correo registrado'}</dd></div>
        <div><dt className="font-semibold">Establecimiento</dt><dd>{d.school.name} (RBD {d.school.rbd})</dd></div>
      </dl>
      {error && <Alert tone="danger">{error}</Alert>}
      {saved && <Alert tone="success" onClose={() => setSaved(false)}>Datos guardados. Ya puede enviar solicitudes.</Alert>}
      <form className="grid gap-3 md:grid-cols-2" aria-label="Datos de contacto" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <SelectField label="Su cargo en el establecimiento" value={roleLabel} onChange={(e) => setRoleLabel(e.target.value)} required>
          <option value="">Seleccione</option>{labels.map((l) => <option key={l}>{l}</option>)}
        </SelectField>
        <FormField label="Teléfono de contacto" hint="Un número donde TI pueda llamarle." value={phone} onChange={(e) => setPhone(e.target.value)} required />
        <div className="md:col-span-2"><Button type="submit" disabled={save.isPending || !roleLabel || phone.trim().length < 7}>Guardar mis datos</Button></div>
      </form>
    </Card>
  );
}

function ProfileCard({ d }: { d: SchoolMe }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { setF(Object.fromEntries(Object.entries(d.techProfile).map(([k, v]) => [k, v == null ? '' : String(v)]))); }, [d.techProfile]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((cur) => ({ ...cur, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => api('/school-portal/profile', { method: 'POST', json: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')) }),
    onSuccess: () => { setError(''); setSaved(true); qc.invalidateQueries({ queryKey: ['school-portal'] }); }, onError: (e) => { setSaved(false); setError(errorMessage(e)); },
  });
  return (
    <Card title="Ficha informática del establecimiento">
      <p className="mb-3 text-sm text-[var(--color-muted)]">
        Cualquier persona del establecimiento puede completarla o corregirla. Ayuda a TI a resolver más rápido. Todo es opcional.
        {d.techUpdatedAt && <> Última actualización: {new Date(d.techUpdatedAt).toLocaleDateString('es-CL')}.</>}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {saved && <Alert tone="success" onClose={() => setSaved(false)}>Ficha guardada.</Alert>}
      <form className="grid gap-3 md:grid-cols-2" aria-label="Ficha informática" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <SelectField label={TECH_LABEL.conectividad} value={f.conectividad ?? ''} onChange={set('conectividad')}><option value="">Seleccione</option>{CONECTIVIDAD.map((c) => <option key={c}>{c}</option>)}</SelectField>
        <FormField label={TECH_LABEL.proveedor} value={f.proveedor ?? ''} onChange={set('proveedor')} maxLength={100} />
        <FormField label={TECH_LABEL.velocidadMbps} type="number" min={0} value={f.velocidadMbps ?? ''} onChange={set('velocidadMbps')} />
        <SelectField label={TECH_LABEL.laboratorio} value={f.laboratorio ?? ''} onChange={set('laboratorio')}><option value="">Seleccione</option><option>Sí</option><option>No</option></SelectField>
        <FormField label={TECH_LABEL.computadores} type="number" min={0} value={f.computadores ?? ''} onChange={set('computadores')} />
        <FormField label={TECH_LABEL.notebooks} type="number" min={0} value={f.notebooks ?? ''} onChange={set('notebooks')} />
        <FormField label={TECH_LABEL.impresoras} type="number" min={0} value={f.impresoras ?? ''} onChange={set('impresoras')} />
        <FormField label={TECH_LABEL.encargadoTi} value={f.encargadoTi ?? ''} onChange={set('encargadoTi')} maxLength={150} />
        <div className="md:col-span-2"><TextAreaField label={TECH_LABEL.observaciones} value={f.observaciones ?? ''} onChange={set('observaciones')} rows={3} maxLength={1000} /></div>
        <div className="md:col-span-2"><Button type="submit" disabled={save.isPending}>Guardar la ficha</Button></div>
      </form>
    </Card>
  );
}

/** «Mi establecimiento»: datos de contacto de la persona y ficha informática del establecimiento. */
export function SchoolPortalPage() {
  const s = useSchoolMe();
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Mi establecimiento' }]} />
      <PageTitle>Mi establecimiento</PageTitle>
      {s.isLoading && <p role="status">Cargando…</p>}
      {s.isError && <Alert tone="warning">Su cuenta aún no está asociada a un establecimiento. Escriba a TI para que la vinculen.</Alert>}
      {s.data && (
        <div className="grid gap-4">
          {!s.data.person.confirmed && <Alert tone="info" title="Falta un paso">Confirme su cargo y su teléfono para poder enviar solicitudes.</Alert>}
          <ContactCard key={s.data.person.confirmed ? 'ok' : 'new'} d={s.data} />
          <ProfileCard d={s.data} />
        </div>
      )}
    </>
  );
}
