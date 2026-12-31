import { useQuery } from '@tanstack/react-query';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Alert, Button, FormField } from '../../components/ui';
import { CSRF_HEADERS } from '../../lib/api';
import { ClaveUnicaButton } from '../auth/auth';
import { KIOSK_CU_FLAG, KIOSK_KEY, clearKioskCu } from './kioskCu';
import { MarkButtons } from './MarkButtons';
import { KioskQr, MarkResult } from './types';

const KEY = KIOSK_KEY;
class KioskError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }

/** La tableta no usa la sesión de una persona: se identifica con su código de equipo. Una respuesta 401 no cierra sesión, solo muestra el mensaje. */
async function kfetch<T>(path: string, token: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1/marcaje/kiosk${path}`, {
    method: init.method ?? 'GET', cache: 'no-store', credentials: 'omit',
    headers: { ...CSRF_HEADERS, 'x-device-token': token, ...(init.json !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new KioskError(Array.isArray(body.message) ? body.message.join('; ') : body.message ?? 'No se pudo completar la operación.', res.status, body.code);
  return body as T;
}

function Enroll({ onDone }: { onDone: (token: string) => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await kfetch('/qr', code.trim()); localStorage.setItem(KEY, code.trim()); onDone(code.trim()); } catch (er) { setError((er as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} aria-label="Inscribir la tableta" className="mx-auto mt-16 max-w-md rounded border border-[var(--color-border)] bg-white p-6">
      <h1 className="mb-2 text-2xl font-bold">Inscribir esta tableta</h1>
      <p className="mb-4 text-sm text-[var(--color-muted)]">Pida a Gestión de Personas el código de la tableta (Administrar marcaje, pestaña Tabletas) y escríbalo o péguelo aquí una sola vez. Puede ir con o sin guiones, en mayúsculas o minúsculas.</p>
      <FormField label="Código de la tableta" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" disabled={busy || code.trim().length < 20}>Inscribir tableta</Button>
    </form>
  );
}

function Terminal({ token, onReset }: { token: string; onReset: () => void }) {
  const qr = useQuery({ queryKey: ['kiosk', 'qr'], queryFn: () => kfetch<KioskQr>('/qr', token), refetchInterval: 20_000, retry: false });
  const offset = useRef(0);
  const [, tick] = useState(0);
  const [run, setRun] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MarkResult | null>(null);
  const [error, setError] = useState<{ text: string; unauthorized?: boolean } | null>(null);
  const runRef = useRef<HTMLInputElement>(null);
  useEffect(() => { clearKioskCu(); }, []);
  useEffect(() => { if (qr.data) offset.current = Date.parse(qr.data.serverNow) - Date.now(); }, [qr.data]);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  useEffect(() => { if (!result) return; const id = setTimeout(() => setResult(null), 6000); return () => clearTimeout(id); }, [result]);
  const now = new Date(Date.now() + offset.current);
  const mark = async (kind: 'ENTRADA' | 'SALIDA') => {
    setBusy(true);
    setError(null);
    try {
      const r = await kfetch<MarkResult>('/mark', token, { method: 'POST', json: { run, pin, kind } });
      setResult(r);
      setRun('');
      setPin('');
      runRef.current?.focus();
    } catch (e) {
      const err = e as KioskError;
      setPin('');
      setError({ text: err.message, unauthorized: err.code === 'TABLETA_NO_AUTORIZADA' });
    } finally { setBusy(false); }
  };
  const unauthorized = error?.unauthorized || (qr.error as KioskError | null)?.code === 'TABLETA_NO_AUTORIZADA';
  const pinOn = qr.data?.pinEnabled !== false;
  const OR = <p className="my-[1.2dvh] flex items-center gap-3 text-[clamp(0.7rem,1.8dvh,0.9rem)] text-[var(--color-muted)]" aria-hidden="true"><span className="h-px flex-1 bg-[var(--color-border)]" />o<span className="h-px flex-1 bg-[var(--color-border)]" /></p>;
  const txt = 'text-center font-semibold text-[clamp(0.9rem,2.4dvh,1.35rem)] leading-snug';
  return (
    <main className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--color-bg,#f4f5f8)] [&_.mb-4]:mb-[1.2dvh]">
      <header className="flex shrink-0 items-center justify-between border-b-4 border-[#e4332c] bg-[#1b2559] px-[max(1.25rem,3dvh)] py-[1.4dvh]">
        <img src="/logos/slep-valparaiso-blanco.png" alt="Servicio Local de Educación Pública Valparaíso | Juan Fernández" className="h-[6dvh] max-h-14 w-auto" />
        <p className="text-right text-[clamp(0.7rem,1.8dvh,0.9rem)] font-medium tracking-wide text-white/85">Control de asistencia</p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-[1.5dvh] p-[1.5dvh] [@media(orientation:landscape)]:flex-row">
      <section aria-label="Reloj y código QR" className="flex min-h-0 min-w-0 flex-[5] flex-col items-center rounded-lg border border-[var(--color-border)] bg-white p-[1.5dvh] text-center shadow-sm [@media(orientation:landscape)]:flex-1">
        <p className="text-[clamp(0.7rem,1.8dvh,0.9rem)] font-semibold text-[var(--color-muted)]">{qr.data?.siteName ?? 'Servicio Local de Educación Pública Valparaíso'}</p>
        <p className="whitespace-nowrap font-bold tabular-nums leading-tight text-[#1b2559] text-[min(11vw,7dvh)]" aria-live="off">{now.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
        <p className="mb-[1dvh] text-[clamp(0.8rem,2.2dvh,1.15rem)] first-letter:uppercase">{now.toLocaleDateString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        {qr.data && <img src={qr.data.image} alt="Código QR para marcar desde el celular" className="min-h-0 w-auto max-w-full flex-1 object-contain" />}
        <p className="mt-[1dvh] text-[clamp(0.7rem,1.8dvh,0.9rem)]">Para marcar desde su celular, escanee este código con la cámara. El código cambia cada pocos segundos.</p>
      </section>
      <section aria-label="Marcar asistencia" className="flex min-h-0 min-w-0 flex-[6] flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-white shadow-sm [@media(orientation:landscape)]:flex-1">
        <div className="border-b border-[var(--color-border)] bg-[#eef0f7] px-4 py-[1.2dvh] text-[#1b2559]">
          <h1 className="text-center font-bold text-[clamp(1.1rem,3.4dvh,1.9rem)]">Marcar asistencia</h1>
        </div>
        <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto p-[1.5dvh] [&_label]:text-[clamp(0.75rem,1.9dvh,0.95rem)] [&_input]:py-[0.8dvh]">
          {result ? (
            <div role="status" className="rounded border-2 border-[var(--color-success,#1f7a3d)] p-4 text-center">
              <p className="font-bold text-[clamp(1.2rem,3.6dvh,2rem)]">{result.name}</p>
              <p className="text-[clamp(1rem,3dvh,1.5rem)]">{result.message}</p>
              {result.repeatNotice && <p className="mt-3 rounded bg-[var(--color-warning-bg)] p-2 text-base font-semibold text-[var(--color-warning)]">Aviso: {result.repeatNotice} Se le avisó por correo; si fue un error, rectifíquelo en la justificación de asistencia.</p>}
              {result.notice && <p className="mt-3 rounded bg-[var(--color-warning-bg)] p-2 text-base font-semibold text-[var(--color-warning)]">{result.notice}</p>}
            </div>
          ) : (
            <>
              <p className={txt}>Escanee el código QR con la cámara de su celular e ingrese con ClaveÚnica.</p>
              {OR}
              <p className={`mb-[1dvh] ${txt}`}>Marcar con ClaveÚnica en esta tableta</p>
              <div className="flex justify-center"><ClaveUnicaButton returnTo="/tableta/marcar" onClick={() => localStorage.setItem(KIOSK_CU_FLAG, String(Date.now()))} /></div>
              {pinOn && (
                <>
                  {OR}
                  <form onSubmit={(e) => e.preventDefault()} aria-label="Marcar con RUN y PIN">
                    <p className={`mb-[0.8dvh] ${txt}`}>Marcar con RUN y PIN: elija entrada o salida</p>
                    <FormField ref={runRef} label="RUN" value={run} onChange={(e) => setRun(e.target.value)} autoComplete="off" placeholder="12.345.678-5" />
                    <FormField label="PIN de 6 dígitos" type="password" inputMode="numeric" maxLength={6} autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
                    {error && <Alert tone="danger">{error.text}</Alert>}
                    <MarkButtons className="mt-2" disabled={busy || run.trim().length < 3 || pin.length !== 6} onMark={mark} />
                    <p className="mt-[1dvh] text-[clamp(0.7rem,1.7dvh,0.85rem)] text-[var(--color-muted)]">¿Aún no tiene PIN? Créelo en «Marcar asistencia» desde su computador o celular.</p>
                  </form>
                </>
              )}
            </>
          )}
          {unauthorized && <div className="mt-3"><Alert tone="warning">Esta tableta no está inscrita o fue desactivada.</Alert><Button type="button" variant="secondary" onClick={onReset}>Volver a inscribir</Button></div>}
          {qr.isError && !unauthorized && <Alert tone="warning">Sin conexión con el servidor. Si el problema continúa, avise a Gestión de Personas: se usa el procedimiento de contingencia.</Alert>}
        </div>
      </section>
      </div>
      <footer className="shrink-0 px-[max(1.25rem,3dvh)] pb-[1.2dvh] text-center text-[clamp(0.6rem,1.5dvh,0.75rem)] leading-snug text-[var(--color-muted)]">
        Error técnico: <span className="font-medium">tecnologia@slepvalparaiso.cl</span> · Consultas sobre sus datos y su asistencia: <span className="font-medium">relojcontrol@slepvalparaiso.cl</span>
      </footer>
    </main>
  );
}
/** Pantalla de la tableta de la oficina (sin sesión de persona). */
export function KioskPage() {
  const [token, setToken] = useState(() => localStorage.getItem(KEY) ?? '');
  const reset = () => { localStorage.removeItem(KEY); setToken(''); };
  return token ? <Terminal token={token} onReset={reset} /> : <Enroll onDone={setToken} />;
}
