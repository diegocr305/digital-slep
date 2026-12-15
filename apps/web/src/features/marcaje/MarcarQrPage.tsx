import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Card, PageTitle } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { KIND_LABEL, MarkResult, Today } from './types';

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

/** Pantalla a la que lleva el QR de la tableta: confirma la marca, pide la ubicación y registra. */
export function MarcarQrPage() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const today = useQuery({ queryKey: ['marcaje', 'today'], queryFn: () => api<Today>('/marcaje/me/today') });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<MarkResult | null>(null);
  const mark = useMutation({
    mutationFn: async () => {
      const pos = await locate();
      return api<MarkResult>('/marcaje/mark/qr', { method: 'POST', json: { token, kind: today.data?.next ?? undefined, ...pos } });
    },
    onSuccess: (r) => { setError(null); setDone(r); qc.invalidateQueries({ queryKey: ['marcaje'] }); },
    onError: (e) => setError(
      !(e instanceof ApiError) && e instanceof Error ? e.message // la ubicación no se pudo obtener
        : e instanceof ApiError && e.body.code === 'FUERA_DEL_AREA' && typeof e.body.distanceM === 'number' ? `${errorMessage(e)} (a unos ${e.body.distanceM} metros de la sede)` : errorMessage(e),
    ),
  });
  const next = today.data?.next;
  return (
    <>
      <Breadcrumb items={[{ label: 'Inicio', to: '/inicio' }, { label: 'Marcar asistencia', to: '/marcaje' }, { label: 'Registrar marca' }]} />
      <PageTitle>Registrar marca</PageTitle>
      {!token && <Alert tone="warning">Escanee con la cámara del celular el código QR que muestra la tableta de la oficina.</Alert>}
      {done && <Alert tone="success" title="Marca registrada">{done.message} <Link className="underline" to="/marcaje">Ver mis marcas</Link></Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!done && !!token && (
        <Card>
          {today.isError && <Alert tone="danger">{errorMessage(today.error)}</Alert>}
          {today.data && !next && <Alert tone="info">Hoy ya registró su entrada y su salida.</Alert>}
          {next && (
            <>
              <p className="mb-3 text-lg">Va a registrar su <strong>{KIND_LABEL[next].toLowerCase()}</strong>. Se consultará su ubicación solo ahora, para comprobar que está en las dependencias del Servicio.</p>
              <Button type="button" disabled={mark.isPending} onClick={() => { setError(null); mark.mutate(); }}>{mark.isPending ? 'Registrando…' : `Registrar mi ${KIND_LABEL[next].toLowerCase()}`}</Button>
            </>
          )}
        </Card>
      )}
    </>
  );
}
