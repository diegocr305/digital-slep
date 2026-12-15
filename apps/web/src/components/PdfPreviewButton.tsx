import { useEffect, useRef, useState } from 'react';
import { errorMessage, fetchPdf } from '../lib/api';
import { Alert, Button } from './ui';

/**
 * Botón que muestra un PDF en pantalla (visor del navegador) sin descargarlo. `json` puede ser una función: se evalúa al hacer clic,
 * para enviar lo que lleva el formulario en ese momento. Con `json` el PDF se pide con POST; sin `json`, con GET.
 */
export function PdfPreviewButton({ label = 'Vista previa', title, url, json, filename, variant = 'secondary', disabled }: {
  label?: string; title: string; url: string; json?: unknown | (() => unknown); filename: string; variant?: 'primary' | 'secondary'; disabled?: boolean;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = async () => {
    opener.current = document.activeElement as HTMLElement | null;
    setBusy(true); setError(null);
    try {
      const body = typeof json === 'function' ? (json as () => unknown)() : json;
      setShown(URL.createObjectURL(await fetchPdf(url, body)));
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const close = () => { if (shown) URL.revokeObjectURL(shown); setShown(null); opener.current?.focus(); };
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Button type="button" variant={variant} disabled={disabled || busy} onClick={open}>{busy ? 'Preparando…' : label}</Button>
      {error && <div className="mt-2"><Alert tone="danger" title="No se pudo mostrar la vista previa" onClose={() => setError(null)}>{error}</Alert></div>}
      {shown && (
        <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-black/60 p-3 sm:p-6">
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] p-3">
              <h2 className="mr-auto text-base font-semibold">{title}</h2>
              <a className="rounded border px-3 py-1.5 text-sm underline" href={shown} target="_blank" rel="noreferrer">Abrir en otra pestaña</a>
              <a className="rounded border px-3 py-1.5 text-sm underline" href={shown} download={filename}>Descargar</a>
              <Button type="button" autoFocus onClick={close}>Cerrar</Button>
            </div>
            <iframe title={title} src={shown} className="h-full w-full flex-1" />
          </div>
        </div>
      )}
    </>
  );
}