import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '../../components/ui';
import { tokenFromQr } from './phoneKey';

type Detector = { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type JsQr = (data: Uint8ClampedArray, w: number, h: number, o?: { inversionAttempts: 'dontInvert' }) => { data: string } | null;

/**
 * Escáner de QR dentro de la app: abre la cámara trasera, lee el QR de la tableta y entrega su código.
 * Usa el lector del navegador (BarcodeDetector) cuando existe y, si no (iPhone), la librería jsQR, que se carga solo al abrir el escáner.
 * Solo acepta QR de una tableta de SLEP Digital; la cámara se apaga al leer, al cerrar o al salir de la pantalla.
 */
export function QrScanner({ onToken, onClose }: { onToken: (token: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  // La cámara se abre una sola vez: el aviso al padre va por referencia para no reiniciarla en cada render.
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const stop = () => { stopped = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError('Este navegador no permite usar la cámara. Escanee el QR con la cámara del celular.'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch (e) {
        const name = (e as { name?: string }).name;
        setError(name === 'NotAllowedError' ? 'No dio permiso para usar la cámara. Actívelo en los permisos del sitio o escanee el QR con la cámara del celular.' : 'No se pudo abrir la cámara. Escanee el QR con la cámara del celular.');
        return;
      }
      if (stopped || !video.current) { stop(); return; }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      const detector: Detector | null = Native ? new Native({ formats: ['qr_code'] }) : null;
      const jsqr: JsQr | null = detector ? null : ((await import('jsqr')).default as unknown as JsQr);
      const tick = async () => {
        if (stopped || !video.current) return;
        const v = video.current;
        let text: string | null = null;
        if (v.readyState >= 2 && v.videoWidth) {
          if (detector) {
            text = (await detector.detect(v).catch(() => []))[0]?.rawValue ?? null;
          } else if (jsqr && ctx) {
            const scale = Math.min(1, 640 / v.videoWidth);
            canvas.width = Math.round(v.videoWidth * scale);
            canvas.height = Math.round(v.videoHeight * scale);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            text = jsqr(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
          }
        }
        if (text) {
          const token = tokenFromQr(text);
          if (token) { stop(); onTokenRef.current(token); return; }
          setWrong(true);
        }
        timer = window.setTimeout(tick, 180);
      };
      tick();
    })();
    return stop;
  }, []);
  return (
    <div role="dialog" aria-modal="true" aria-label="Escanear el QR de la tableta" className="fixed inset-0 z-50 flex flex-col bg-black/80 p-3">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3">
        <div className="flex items-center justify-between text-white">
          <h2 className="text-lg font-bold">Escanear el QR de la tableta</h2>
          <Button type="button" variant="secondary" onClick={onClose} autoFocus>Cerrar</Button>
        </div>
        {error ? <Alert tone="warning">{error}</Alert> : (
          <>
            <video ref={video} className="w-full flex-1 rounded bg-black object-cover" muted playsInline aria-label="Vista de la cámara" />
            <p className="text-center text-white">Apunte la cámara al código QR que muestra la tableta de la oficina.</p>
            {wrong && <Alert tone="warning">Ese código no es de una tableta de SLEP Digital. Escanee el QR de la tableta de la oficina.</Alert>}
          </>
        )}
      </div>
    </div>
  );
}
