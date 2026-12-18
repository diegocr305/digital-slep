import { useMutation } from '@tanstack/react-query';
import { FormEvent, ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, AppFooter, Button, Card, FormField, LinkButton, PublicHeader, SelectField, Stepper, TextAreaField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { usePageMeta } from '../../lib/seo';
import { CATEGORY_HELP, OirsInfo, dmy, dmyTime, useOirsInfo } from './oirs';

const post = <T,>(path: string, json: unknown) => api<T>(`/oirs/public${path}`, { method: 'POST', json });

/** Aviso en pantalla de lo que es de ejemplo: solo fuera de producción. */
export function DemoNotice({ info }: { info?: OirsInfo }) {
  if (!info?.demo) return null;
  return (
    <Alert tone="warning" title="Ambiente de pruebas: contenido de ejemplo">
      Esta página funciona con datos de prueba y no tiene validez. Lo siguiente está por validar antes de publicarla:
      <ul className="mt-1 list-disc pl-5">{info.pendingValidation.map((p) => <li key={p}>{p}</li>)}</ul>
    </Alert>
  );
}
/** Etiqueta junto a un valor de ejemplo. */
const ToValidate = ({ show }: { show: boolean }) => (show ? <span className="ml-2 rounded-full bg-[var(--color-warning-bg)] px-2 py-0.5 text-xs font-bold text-[var(--color-warning)]">Ejemplo: por validar</span> : null);

function Shell({ children, info }: { children: ReactNode; info?: OirsInfo }) {
  return (
    <>
      <PublicHeader title="OIRS · Atención ciudadana" />
      <main id="contenido" className="mx-auto max-w-4xl space-y-4 px-4 py-6">
        <DemoNotice info={info} />
        {children}
      </main>
      <AppFooter />
    </>
  );
}

// ---------- portada ----------
export function OirsLandingPage() {
  usePageMeta('OIRS: reclamos, solicitudes, sugerencias y felicitaciones', '/oirs', 'Oficina de Informaciones, Reclamos y Sugerencias del Servicio Local de Educación Pública de Valparaíso.');
  const { data: info } = useOirsInfo();
  const demo = !!info?.demo;
  return (
    <Shell info={info}>
      <h1 className="text-[1.75rem] text-[var(--color-ink)]">Oficina de Informaciones, Reclamos y Sugerencias</h1>
      <p className="text-[var(--color-ink)]">
        Aquí puede hacer una solicitud, sugerencia, felicitación, reclamo o denuncia al Servicio Local de Educación Pública de Valparaíso. Le responderemos por escrito y podrá seguir el estado de su caso.
      </p>
      <div className="flex flex-wrap gap-3">
        <LinkButton to="/oirs/ingresar">Ingresar una solicitud</LinkButton>
        <LinkButton to="/oirs/consultar" variant="secondary">Consultar mi solicitud</LinkButton>
      </div>
      <section aria-labelledby="tipos">
        <h2 id="tipos" className="mb-2 text-xl text-[var(--color-ink)]">¿Qué puede presentar?</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(info?.policy.categories ?? []).map((c) => (
            <Card key={c.code} title={c.label}>
              <p className="text-sm">{CATEGORY_HELP[c.code]}</p>
              {c.days !== null && (
                <p className="mt-2 text-sm font-semibold">Plazo máximo de respuesta: {c.days} días hábiles<ToValidate show={demo && !info?.policy.validated} /></p>
              )}
            </Card>
          ))}
        </div>
      </section>
      <section aria-labelledby="como">
        <h2 id="como" className="mb-2 text-xl text-[var(--color-ink)]">Cómo funciona</h2>
        <ol className="list-decimal space-y-1 pl-6">
          <li>Escribe su correo y recibe un código para confirmarlo.</li>
          <li>Completa el formulario y recibe un número y un código de seguimiento.</li>
          <li>La OIRS revisa su caso y lo deriva a las áreas que corresponda.</li>
          <li>Recibe la respuesta en su correo. También puede consultarla con su código de seguimiento.</li>
        </ol>
      </section>
      {info?.contact && (
        <Card title={<>Contacto y atención presencial<ToValidate show={demo && !info.contact.validated} /></>}>
          <ul className="space-y-1 text-sm">
            {info.contact.address && <li>Dirección: {info.contact.address}</li>}
            {info.contact.hours && <li>Horario: {info.contact.hours}</li>}
            {info.contact.phone && <li>Teléfono: {info.contact.phone}</li>}
            {info.contact.email && <li>Correo: {info.contact.email}</li>}
            {info.contact.note && <li>{info.contact.note}</li>}
          </ul>
        </Card>
      )}
      <p className="text-sm text-[var(--color-muted)]">
        Las solicitudes de acceso a la información pública (Ley de Transparencia) se presentan en el portal de Transparencia del Servicio. <Link className="underline" to="/oirs/privacidad">Aviso de privacidad</Link>
      </p>
    </Shell>
  );
}

export function OirsPrivacyPage() {
  usePageMeta('Aviso de privacidad de la OIRS', null);
  const { data: info } = useOirsInfo();
  return (
    <Shell info={info}>
      <h1 className="text-[1.75rem] text-[var(--color-ink)]">Aviso de privacidad<ToValidate show={!!info?.demo} /></h1>
      <p>Los datos que usted escribe (nombre, correo, RUN y teléfono si los informa, y el contenido de su caso) se usan solo para atender su solicitud y responderle. Los ve el equipo de la OIRS y las personas del Servicio a quienes se derive el caso; ellas no ven su correo ni su teléfono.</p>
      <p>Guardamos su caso para dejar constancia de la respuesta. El plazo de conservación y el detalle legal los define el Servicio. Si necesita corregir o retirar sus datos, escríbanos usando los datos de contacto de la OIRS.</p>
      <p className="text-sm text-[var(--color-muted)]">Texto de ejemplo, pendiente de redacción por la unidad jurídica.</p>
      <LinkButton to="/oirs" variant="secondary">Volver</LinkButton>
    </Shell>
  );
}

// ---------- ingreso ----------
type Step = 'email' | 'code' | 'form' | 'done';
interface Done { code: string; trackingCode: string; dueAt: string | null; deliveryMode: string }

export function OirsEntryPage() {
  usePageMeta('Ingresar una solicitud a la OIRS', null);
  const { data: info } = useOirsInfo();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [trap, setTrap] = useState('');
  const [masked, setMasked] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [form, setForm] = useState({ category: 'SOLICITUD', name: '', run: '', phone: '', subject: '', description: '', sensitive: false, consent: false });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const sendCode = useMutation({
    mutationFn: () => post<{ maskedEmail: string; devCode?: string }>('/code', { email, website: trap }),
    onSuccess: (r) => { setMasked(r.maskedEmail); setDevCode(r.devCode ?? null); setStep('code'); },
  });
  const verify = useMutation({
    mutationFn: () => post<{ token: string }>('/verify', { email, code }),
    onSuccess: (r) => { setToken(r.token); setStep('form'); },
  });
  const create = useMutation({
    mutationFn: () => post<Done>('/requests', { token, ...form, run: form.run || undefined, phone: form.phone || undefined }),
    onSuccess: (r) => { setDone(r); setStep('done'); },
  });
  const steps = [
    { label: 'Correo', state: step === 'email' ? 'active' : 'done' },
    { label: 'Código', state: step === 'code' ? 'active' : step === 'email' ? 'todo' : 'done' },
    { label: 'Su caso', state: step === 'form' ? 'active' : step === 'done' ? 'done' : 'todo' },
    { label: 'Listo', state: step === 'done' ? 'done' : 'todo' },
  ] as const;
  const submit = (fn: () => void) => (e: FormEvent) => { e.preventDefault(); fn(); };
  const err = (m: { isError: boolean; error: unknown }) => (m.isError ? <Alert tone="danger">{errorMessage(m.error)}</Alert> : null);

  return (
    <Shell info={info}>
      <h1 className="text-[1.75rem] text-[var(--color-ink)]">Ingresar una solicitud</h1>
      <Stepper steps={[...steps]} />
      {step === 'email' && (
        <Card title="1. Confirme su correo">
          <form onSubmit={submit(() => sendCode.mutate())} className="space-y-3">
            <p className="text-sm">Le enviaremos un código para confirmar que el correo es suyo. Allí también recibirá la respuesta.</p>
            <FormField label="Correo electrónico" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            {/* Campo trampa: las personas no lo ven. */}
            <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px' }}><label>No complete este campo<input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label></div>
            {err(sendCode)}
            <Button type="submit" disabled={sendCode.isPending}>{sendCode.isPending ? 'Enviando…' : 'Enviar código'}</Button>
          </form>
        </Card>
      )}
      {step === 'code' && (
        <Card title="2. Escriba el código">
          <form onSubmit={submit(() => verify.mutate())} className="space-y-3">
            <p className="text-sm">Enviamos un código de 6 dígitos a {masked}. Vence en 10 minutos.</p>
            {devCode && <Alert tone="info" title="Ambiente de pruebas">El correo no sale desde este ambiente. Su código es <strong>{devCode}</strong>.</Alert>}
            <FormField label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            {err(verify)}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={verify.isPending || code.length !== 6}>Verificar</Button>
              <Button type="button" variant="secondary" onClick={() => { setCode(''); setStep('email'); }}>Cambiar el correo</Button>
            </div>
          </form>
        </Card>
      )}
      {step === 'form' && (
        <Card title="3. Cuéntenos su caso">
          <form onSubmit={submit(() => create.mutate())} className="space-y-3">
            <SelectField label="Tipo" value={form.category} onChange={(e) => set('category', e.target.value)} description={CATEGORY_HELP[form.category]}>
              {(info?.policy.categories ?? []).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </SelectField>
            <FormField label="Nombre completo" autoComplete="name" required minLength={3} value={form.name} onChange={(e) => set('name', e.target.value)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="RUN (opcional)" autoComplete="off" value={form.run} onChange={(e) => set('run', e.target.value)} hint="Ejemplo: 12.345.678-5" />
              <FormField label="Teléfono (opcional)" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
            </div>
            <FormField label="Asunto" required minLength={5} maxLength={150} value={form.subject} onChange={(e) => set('subject', e.target.value)} />
            <TextAreaField label="Descripción" required minLength={10} maxLength={4000} rows={7} value={form.description} onChange={(e) => set('description', e.target.value)} description="Explique lo ocurrido o lo que necesita, con las fechas y los nombres que ayuden a atenderle." />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={form.sensitive} onChange={(e) => set('sensitive', e.target.checked)} />
              <span>Mi caso incluye datos personales sensibles. La respuesta se entregará en forma presencial, previa verificación de identidad.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={form.consent} onChange={(e) => set('consent', e.target.checked)} required />
              <span>He leído el <Link className="underline" to="/oirs/privacidad" target="_blank">aviso de privacidad</Link> y acepto que se usen mis datos para atender este caso.</span>
            </label>
            {err(create)}
            <Button type="submit" disabled={create.isPending || !form.consent}>{create.isPending ? 'Enviando…' : 'Enviar solicitud'}</Button>
          </form>
        </Card>
      )}
      {step === 'done' && done && (
        <Card title="Recibimos su solicitud">
          <div className="space-y-3">
            <Alert tone="success">Su caso quedó registrado. También enviamos estos datos a su correo.</Alert>
            <dl className="grid gap-2 sm:grid-cols-2">
              <div><dt className="text-sm text-[var(--color-muted)]">Número</dt><dd className="text-lg font-bold">{done.code}</dd></div>
              <div><dt className="text-sm text-[var(--color-muted)]">Código de seguimiento</dt><dd className="font-mono text-lg font-bold tracking-wider">{done.trackingCode}</dd></div>
              {done.dueAt && <div><dt className="text-sm text-[var(--color-muted)]">Plazo máximo de respuesta<ToValidate show={!!info?.demo && !info.policy.validated} /></dt><dd className="font-semibold">{dmy(done.dueAt)}</dd></div>}
            </dl>
            <p className="text-sm">Guarde el código de seguimiento: lo necesitará, junto con su correo, para consultar el estado.</p>
            {done.deliveryMode === 'PRESENCIAL' && <Alert tone="info">Como indicó datos sensibles, la respuesta se retira en forma presencial en la OIRS, con su cédula de identidad.</Alert>}
            <div className="flex flex-wrap gap-2"><LinkButton to="/oirs/consultar" variant="secondary">Consultar el estado</LinkButton><LinkButton to="/oirs" variant="tertiary">Volver al inicio</LinkButton></div>
          </div>
        </Card>
      )}
    </Shell>
  );
}

// ---------- consulta ----------
interface Tracked {
  code: string; category: string; subject: string; status: string; createdAt: string; dueAt: string | null; timeline: { label: string; at: string }[];
  deliveryMode: string; deliveryStatus: string; response: { body: string; signature: string; at: string } | null; pickupNote: string | null;
}
export function OirsTrackPage() {
  usePageMeta('Consultar una solicitud a la OIRS', null);
  const { data: info } = useOirsInfo();
  const [tracking, setTracking] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [trap, setTrap] = useState('');
  const [sent, setSent] = useState<{ maskedEmail: string; devCode?: string } | null>(null);
  const [view, setView] = useState<Tracked | null>(null);
  const ask = useMutation({ mutationFn: () => post<{ maskedEmail: string; devCode?: string }>('/track/code', { trackingCode: tracking, email, website: trap }), onSuccess: setSent });
  const open = useMutation({ mutationFn: () => post<Tracked>('/track', { trackingCode: tracking, email, code }), onSuccess: setView });
  const submit = (fn: () => void) => (e: FormEvent) => { e.preventDefault(); fn(); };
  return (
    <Shell info={info}>
      <h1 className="text-[1.75rem] text-[var(--color-ink)]">Consultar mi solicitud</h1>
      {!view && (
        <Card title={sent ? 'Escriba el código que le enviamos' : 'Datos de su solicitud'}>
          {!sent ? (
            <form onSubmit={submit(() => ask.mutate())} className="space-y-3">
              <FormField label="Código de seguimiento" autoComplete="off" required value={tracking} onChange={(e) => setTracking(e.target.value)} hint="Ejemplo: ABCD-EFGH-JKMN" />
              <FormField label="Correo con el que hizo la solicitud" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px' }}><label>No complete este campo<input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label></div>
              {ask.isError && <Alert tone="danger">{errorMessage(ask.error)}</Alert>}
              <Button type="submit" disabled={ask.isPending}>{ask.isPending ? 'Enviando…' : 'Enviar código a mi correo'}</Button>
            </form>
          ) : (
            <form onSubmit={submit(() => open.mutate())} className="space-y-3">
              <p className="text-sm">Si los datos coinciden con una solicitud, enviamos un código de 6 dígitos a {sent.maskedEmail}. Vence en 10 minutos.</p>
              {sent.devCode && <Alert tone="info" title="Ambiente de pruebas">El correo no sale desde este ambiente. Su código es <strong>{sent.devCode}</strong>.</Alert>}
              <FormField label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              {open.isError && <Alert tone="danger">{errorMessage(open.error)}</Alert>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={open.isPending || code.length !== 6}>Ver el estado</Button>
                <Button type="button" variant="secondary" onClick={() => { setSent(null); setCode(''); }}>Volver</Button>
              </div>
            </form>
          )}
        </Card>
      )}
      {view && (
        <Card title={`Solicitud ${view.code}`}>
          <div className="space-y-3">
            <dl className="grid gap-2 sm:grid-cols-2">
              <div><dt className="text-sm text-[var(--color-muted)]">Tipo</dt><dd className="font-semibold">{view.category}</dd></div>
              <div><dt className="text-sm text-[var(--color-muted)]">Estado</dt><dd className="font-semibold">{view.status}</dd></div>
              <div className="sm:col-span-2"><dt className="text-sm text-[var(--color-muted)]">Asunto</dt><dd>{view.subject}</dd></div>
              {view.dueAt && <div><dt className="text-sm text-[var(--color-muted)]">Plazo máximo de respuesta<ToValidate show={!!info?.demo && !info.policy.validated} /></dt><dd>{dmy(view.dueAt)}</dd></div>}
            </dl>
            <ol className="space-y-1 border-l-2 border-[var(--color-primary)] pl-4 text-sm">
              {view.timeline.map((t) => <li key={t.label}><strong>{t.label}</strong> · {dmyTime(t.at)}</li>)}
            </ol>
            {view.pickupNote && <Alert tone="info">{view.pickupNote}</Alert>}
            {view.response && (
              <section aria-label="Respuesta" className="rounded-[var(--radius-lg)] border border-[var(--color-card-border)] p-3">
                <h2 className="mb-1 text-lg">Respuesta del {dmyTime(view.response.at)}</h2>
                <p className="whitespace-pre-line">{view.response.body}</p>
                <p className="mt-3 whitespace-pre-line text-sm text-[var(--color-muted)]">{view.response.signature}</p>
              </section>
            )}
            <Button variant="secondary" onClick={() => { setView(null); setSent(null); setCode(''); }}>Consultar otra</Button>
          </div>
        </Card>
      )}
    </Shell>
  );
}
