import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, PageTitle } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { useMe } from '../auth/auth';
import { MarkButtons } from './MarkButtons';
import { phoneKey } from './phoneKey';
import { QrScanner } from './QrScanner';
import { KIND_LABEL, Kind, MarkResult, Today } from './types';

/** Obtiene la ubicación del celular en el momento de marcar. No hay seguimiento. */
function locate(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Este navegador no permite obtener la ubicación. Use la tableta.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'No se pudo obtener su ubicación porque no dio permiso. Active la ubicación del navegador para este sitio y vuelva a intentar, o use la tableta.' : 'No se pudo obtener su ubicación. Salga a un lugar abierto y vuelva a intentar, o use la tableta.')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}

type GeoPermission = 'granted' | 'prompt' | 'denied' | 'unknown';
/**
 * Estado del permiso de ubicación del navegador para este sitio. El navegador pide el permiso una sola vez y recuerda la respuesta:
 * ninguna página puede volver a pedirlo si se bloqueó. Algunos navegadores no informan el estado: queda «unknown».
 */
function useGeoPermission(): [GeoPermission, () => void] {
  const [state, setState] = useState<GeoPermission>('unknown');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let alive = true;
    const onChange = () => { if (status && alive) setState(status.state as GeoPermission); };
    navigator.permissions?.query({ name: 'geolocation' as PermissionName })
      .then((s) => { status = s; if (alive) setState(s.state as GeoPermission); s.addEventListener?.('change', onChange); })
      .catch(() => { if (alive) setState('unknown'); });
    return () => { alive = false; status?.removeEventListener?.('change', onChange); };
  }, [tick]);
  return [state, () => setTick((n) => n + 1)];
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
/** Explica antes de marcar por qué se pide la ubicación y si el permiso está activo, por activar o bloqueado. */
function LocationNotice({ state, onRecheck }: { state: GeoPermission; onRecheck: () => void }) {
  if (state === 'granted') return <Alert tone="success" title="Permiso de ubicación activo">Al registrar, el celular informará su ubicación una sola vez para comprobar que está en las dependencias del Servicio.</Alert>;
  if (state === 'denied') {
    return (
      <Alert tone="danger" title="La ubicación está bloqueada para este sitio">
        <p>Sin la ubicación no se puede marcar desde el celular. Para activarla:</p>
        {isIos()
          ? <p className="mt-1">En el iPhone: <strong>Ajustes &gt; Privacidad y seguridad &gt; Localización</strong>, active la localización y para <strong>Safari</strong> elija «Al usar la app». Si usa la app instalada, revise también su permiso de ubicación.</p>
          : <p className="mt-1">En Android (Chrome): toque el <strong>candado</strong> junto a la dirección &gt; <strong>Permisos</strong> &gt; <strong>Ubicación</strong> &gt; <strong>Permitir</strong>. Revise además que la ubicación del celular esté encendida.</p>}
        <p className="mt-1">O marque en la tableta de la oficina con su RUN y PIN.</p>
        <div className="mt-2"><Button type="button" variant="secondary" onClick={onRecheck}>Ya lo activé, comprobar de nuevo</Button></div>
      </Alert>
    );
  }
  return <Alert tone="info" title="Se pedirá su ubicación">Al tocar el botón, el celular le preguntará si permite usar su ubicación: elija <strong>«Permitir»</strong>. Se consulta solo en ese momento para comprobar que está en las dependencias del Servicio; no se le sigue ni se guardan sus coordenadas.</Alert>;
}
/** Pantalla a la que lleva el QR de la tableta: confirma la marca, pide la ubicación y registra. */
export function MarcarQrPage() {
  const [permission, recheck] = useGeoPermission();
  const nav = useNavigate();
  const { me, logout } = useMe();
  const [scanning, setScanning] = useState(false);
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const today = useQuery({ queryKey: ['marcaje', 'today'], queryFn: () => api<Today>('/marcaje/me/today') });
  const [error, setError] = useState<string | null>(null);
  const [switchLogin, setSwitchLogin] = useState(false);
  const [done, setDone] = useState<MarkResult | null>(null);
  const mark = useMutation({
    mutationFn: async (kind: Kind) => {
      const pos = await locate();
      return api<MarkResult>('/marcaje/mark/qr', { method: 'POST', json: { token, kind, ...pos, phoneKey: phoneKey() || undefined } });
    },
    onSuccess: (r) => { setError(null); setDone(r); qc.invalidateQueries({ queryKey: ['marcaje'] }); },
    onError: (e) => { recheck();
      if (e instanceof ApiError && e.body.code === 'METODO_NO_PERMITIDO') { setSwitchLogin(true); setError('Para marcar use su ClaveÚnica. Esta sesión se abrió con otro método de ingreso: cierre sesión e ingrese con ClaveÚnica.'); return; }
      setSwitchLogin(false);
      setError(
      !(e instanceof ApiError) && e instanceof Error ? e.message // la ubicación no se pudo obtener
        : e instanceof ApiError && e.body.code === 'FUERA_DEL_AREA' && typeof e.body.distanceM === 'number' ? `${errorMessage(e)} (a unos ${e.body.distanceM.toLocaleString('es-CL')} metros de la sede)` : errorMessage(e),
    ); },
  });
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Marcar asistencia', to: '/marcaje' }, { label: 'Registrar marca' }]} />
      <PageTitle>Registrar marca</PageTitle>
      {!token && (
        <Alert tone="warning">
          Escanee el código QR que muestra la tableta de la oficina.
          <div className="mt-2"><Button type="button" onClick={() => setScanning(true)}>Escanear el QR de la tableta</Button></div>
        </Alert>
      )}
      {scanning && <QrScanner onClose={() => setScanning(false)} onToken={(t) => { setScanning(false); nav(`/marcar?t=${encodeURIComponent(t)}`, { replace: true }); }} />}
      {done && <Alert tone="success" title="Marca registrada">{done.message} <Link className="underline" to="/marcaje">Ver mis marcas</Link></Alert>}
      {done?.repeatNotice && <Alert tone="warning" title="Marca repetida">{done.repeatNotice} Es solo un aviso, que también le llegó por correo: si fue intencional, no tiene que hacer nada; si fue un error, rectifíquelo en la justificación de asistencia.</Alert>}
      {done?.observation && <Alert tone="warning" title="Marca observada">{done.observation}</Alert>}
      {done?.phoneRegistered && <Alert tone="info" title="Este celular quedó registrado">Desde ahora es su celular para marcar. Puede cambiarle el nombre o quitarlo en <Link className="underline" to="/marcaje">Marcar asistencia</Link>.</Alert>}
      {error && <Alert tone="danger">{error}{switchLogin && <div className="mt-2"><Button type="button" onClick={() => logout()}>Cerrar sesión e ingresar con ClaveÚnica</Button></div>}</Alert>}
      {!done && !!token && (
        <Card>
          {today.isError && <Alert tone="danger">{errorMessage(today.error)}</Alert>}
          {!!today.data?.marks.length && <p className="mb-3 text-sm">Marcas de hoy: {today.data.marks.map((m) => `${KIND_LABEL[m.kind].toLowerCase()} ${m.time}`).join(', ')}.</p>}
          <p className="mb-3 text-lg">Elija qué va a registrar: <strong>entrada</strong> si llega o vuelve, <strong>salida</strong> si se retira.</p>
          {me && <p className="mb-3 text-sm">Sesión de <strong>{me.fullName}</strong>. ¿No es usted? <button type="button" className="underline" onClick={() => logout()}>Cambiar de persona</button> (cierra esta sesión y la de ClaveÚnica; luego escanee el QR otra vez).</p>}
          <LocationNotice state={permission} onRecheck={recheck} />
          <MarkButtons disabled={mark.isPending || permission === 'denied'} pending={mark.isPending ? mark.variables : null} onMark={(k) => { setError(null); mark.mutate(k); }} />
          {mark.isPending && <p className="mt-2 text-sm">Obteniendo su ubicación y registrando…</p>}
        </Card>
      )}
    </>
  );
}
