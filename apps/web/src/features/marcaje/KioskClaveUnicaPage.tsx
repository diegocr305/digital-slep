import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { KIOSK_CU_FLAG, KIOSK_KEY } from './kioskCu';
import { MarkButtons } from './MarkButtons';
import { Kind, MarkResult, Today } from './types';
const IDLE_SECONDS = 45;
const DONE_SECONDS = 5;
/**
 * Pantalla de la tableta tras ingresar con ClaveÚnica: la persona confirma su marca y la sesión se cierra sola
 * (también la de ClaveÚnica), ya sea al terminar, al cancelar o por inactividad. La tableta nunca queda con una sesión abierta.
 */
export function KioskClaveUnicaPage() {
  const { me, logout } = useMe();
  const token = localStorage.getItem(KIOSK_KEY) ?? '';
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  /** Cierra la sesión una sola vez y deja de consultar la API: una consulta con la sesión ya cerrada (401) mandaría a la pantalla de sesión expirada antes de cerrar ClaveÚnica. */
  const leave = () => { if (leavingRef.current) return; leavingRef.current = true; setLeaving(true); void logout(); };
  const today = useQuery({ queryKey: ['marcaje', 'today'], queryFn: () => api<Today>('/marcaje/me/today'), retry: false, enabled: !leaving, refetchOnWindowFocus: false });
  const [done, setDone] = useState<MarkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(IDLE_SECONDS);
  const mark = useMutation({
    mutationFn: (kind: Kind) => api<MarkResult>('/marcaje/mark/tablet', { method: 'POST', headers: { 'x-device-token': token }, json: { kind } }),
    onSuccess: (r) => { setError(null); setDone(r); },
    onError: (e) => setError(e instanceof ApiError ? errorMessage(e) : 'No se pudo registrar la marca.'),
  });
  useEffect(() => { localStorage.setItem(KIOSK_CU_FLAG, String(Date.now())); }, []);
  useEffect(() => {
    const id = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (done) setLeft(DONE_SECONDS); }, [done]);
  useEffect(() => { if (left <= 0) leave(); });
  return (
    <main className="mx-auto mt-10 max-w-lg rounded border border-[var(--color-border)] bg-white p-6 text-center">
      {!token && <Alert tone="danger">Esta pantalla solo funciona en la tableta inscrita de la oficina.</Alert>}
      <p className="text-sm text-[var(--color-muted)]">Sesión de</p>
      <p className="mb-4 text-2xl font-bold">{me?.fullName}</p>
      {done ? (
        <div role="status">
          <p className="text-xl font-semibold">{done.message}</p>
          {done.repeatNotice && <p className="mt-2 rounded bg-[var(--color-warning-bg)] p-2 text-sm font-semibold text-[var(--color-warning)]">Aviso: {done.repeatNotice} Se le avisó por correo; si fue un error, rectifíquelo en la justificación de asistencia.</p>}
          <p className="mt-2 text-sm">Cerrando su sesión en {Math.max(left, 0)} s…</p>
        </div>
      ) : (
        <>
          {today.isError && <Alert tone="danger">{errorMessage(today.error)}</Alert>}
          {error && <Alert tone="danger">{error}</Alert>}
          {token && (
            <>
              <p className="mb-3 text-lg font-semibold">¿Qué va a registrar?</p>
              <MarkButtons className="py-1" disabled={mark.isPending} pending={mark.isPending ? mark.variables : null} onMark={(k) => { setError(null); mark.mutate(k); }} />
            </>
          )}
          <p className="mt-3 text-sm text-[var(--color-muted)]">Por seguridad, la sesión se cierra sola en {Math.max(left, 0)} s.</p>
        </>
      )}
      <div className="mt-4"><Button type="button" variant="secondary" onClick={leave}>{done ? 'Cerrar sesión ahora' : 'Cancelar y cerrar sesión'}</Button></div>
    </main>
  );
}