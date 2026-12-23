import { useEffect, useRef, useState } from 'react';
import { Alert, Button } from '../../components/ui';
export const MAX_FILES = 5;
const DOC_MB = 10;
const VIDEO_MB = 25;
const ALLOWED = /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|webp|mp4|mov|webm)$/i;
const VIDEO = /\.(mp4|mov|webm)$/i;
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm';
const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** Revisa los archivos nuevos contra los ya elegidos: devuelve la lista final y qué se descartó y por qué. */
export function addFiles(current: File[], incoming: File[]): { files: File[]; problems: string[] } {
  const files = [...current];
  const problems: string[] = [];
  for (const f of incoming) {
    if (!ALLOWED.test(f.name)) { problems.push(`«${f.name}»: formato no permitido.`); continue; }
    const max = (VIDEO.test(f.name) ? VIDEO_MB : DOC_MB) * 1024 * 1024;
    if (f.size > max) { problems.push(`«${f.name}» pesa ${size(f.size)} y el máximo es ${VIDEO.test(f.name) ? VIDEO_MB : DOC_MB} MB.`); continue; }
    if (files.length >= MAX_FILES) { problems.push(`Solo se pueden adjuntar ${MAX_FILES} archivos por mensaje: «${f.name}» no se agregó.`); continue; }
    files.push(f);
  }
  return { files, problems };
}
/** Las capturas pegadas llegan todas como «image.png»: se les da un nombre distinguible. */
function named(f: File, i: number): File {
  if (!/^image\.(png|jpe?g|webp)$/i.test(f.name)) return f;
  const ext = f.name.split('.').pop();
  const t = new Date().toLocaleTimeString('es-CL', { hour12: false }).replace(/:/g, '');
  return new File([f], `captura-${t}${i ? `-${i + 1}` : ''}.${ext}`, { type: f.type });
}
/** Evidencia de un mensaje: arrastrar y soltar, pegar capturas con Ctrl+V o elegir archivos. */
export function EvidenceDrop({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const take = (incoming: File[]) => {
    const r = addFiles(filesRef.current, incoming.map(named));
    setProblems(r.problems);
    onChange(r.files);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (!pasted.length) return; // texto: se pega normal
      e.preventDefault();
      take(pasted);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div role="group" aria-label="Evidencia">
      <div
        className={`rounded border-2 border-dashed p-4 text-center ${over ? 'border-[#1b2559] bg-[#eef1f6]' : 'border-[var(--color-border)]'}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(Array.from(e.dataTransfer.files)); }}
      >
        <p className="font-semibold">Evidencia (opcional)</p>
        <p className="text-sm">Arrastre archivos aquí, pegue una captura con Ctrl+V o</p>
        <Button type="button" variant="secondary" onClick={() => input.current?.click()}>Elegir archivos</Button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Adjuntar archivos" tabIndex={-1}
          onChange={(e) => { take(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <p className="mt-2 text-xs text-[var(--color-muted)]">Hasta {MAX_FILES} archivos. PDF, Word, Excel, PowerPoint e imágenes (PNG, JPG, WebP) de hasta {DOC_MB} MB. Videos cortos (MP4, MOV, WebM) de hasta {VIDEO_MB} MB.</p>
      </div>
      {problems.length > 0 && <Alert tone="warning">{problems.map((p) => <p key={p}>{p}</p>)}</Alert>}
      {files.length > 0 && (
        <ul className="mt-2 grid gap-1" aria-label="Archivos elegidos">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded border border-[var(--color-border)] px-3 py-1 text-sm">
              <span className="truncate">{f.name} <span className="text-[var(--color-muted)]">({size(f.size)})</span></span>
              <button type="button" className="underline" aria-label={`Quitar ${f.name}`} onClick={() => { setProblems([]); onChange(files.filter((_, j) => j !== i)); }}>Quitar</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}