import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { EvidenceDrop, MAX_FILES, addFiles } from './EvidenceDrop';
const file = (name: string, bytes = 10) => new File([new Uint8Array(bytes)], name);
describe('addFiles', () => {
  it('acepta documentos, imágenes y videos, y descarta lo que no corresponde', () => {
    const r = addFiles([], [file('a.pdf'), file('b.PNG'), file('c.mp4'), file('d.exe'), file('e.heic'), file('grande.pdf', 11 * 1024 * 1024), file('video-grande.mov', 26 * 1024 * 1024)]);
    expect(r.files.map((f) => f.name)).toEqual(['a.pdf', 'b.PNG', 'c.mp4']);
    expect(r.problems).toHaveLength(4);
    expect(r.problems.join(' ')).toMatch(/d\.exe.*formato no permitido/);
    expect(r.problems.join(' ')).toMatch(/grande\.pdf.*máximo es 10 MB/);
    expect(r.problems.join(' ')).toMatch(/video-grande\.mov.*máximo es 25 MB/);
  });
  it('un video puede pesar más que un documento y el total no pasa de cinco', () => {
    expect(addFiles([], [file('v.mp4', 20 * 1024 * 1024)]).files).toHaveLength(1);
    const r = addFiles([], Array.from({ length: MAX_FILES + 2 }, (_, i) => file(`f${i}.png`)));
    expect(r.files).toHaveLength(MAX_FILES);
    expect(r.problems).toHaveLength(2);
  });
});
describe('EvidenceDrop', () => {
  function Host() { const [files, setFiles] = useState<File[]>([]); return <EvidenceDrop files={files} onChange={setFiles} />; }
  it('arrastrar y soltar agrega archivos y se pueden quitar', () => {
    render(<Host />);
    fireEvent.drop(screen.getByRole('group', { name: 'Evidencia' }).firstElementChild!, { dataTransfer: { files: [file('informe.pdf'), file('foto.jpg')] } });
    expect(screen.getByRole('list', { name: 'Archivos elegidos' })).toHaveTextContent('informe.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar informe.pdf' }));
    expect(screen.queryByText(/informe\.pdf/)).not.toBeInTheDocument();
    expect(screen.getByText(/foto\.jpg/)).toBeInTheDocument();
  });
  it('pegar una captura con Ctrl+V la agrega con un nombre propio; pegar texto no hace nada', () => {
    render(<Host />);
    const png = new File([new Uint8Array(5)], 'image.png', { type: 'image/png' });
    const ev = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown };
    ev.clipboardData = { files: [png] };
    act(() => { document.dispatchEvent(ev); });
    expect(screen.getByRole('list', { name: 'Archivos elegidos' })).toHaveTextContent(/captura-\d+\.png/);
    expect(ev.defaultPrevented).toBe(true);
    const text = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown };
    text.clipboardData = { files: [] };
    act(() => { document.dispatchEvent(text); });
    expect(text.defaultPrevented).toBe(false);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
  it('muestra por qué no se agregó un archivo', () => {
    render(<Host />);
    fireEvent.change(screen.getByLabelText('Adjuntar archivos'), { target: { files: [file('virus.exe')] } });
    expect(screen.getByText(/virus\.exe.*formato no permitido/)).toBeInTheDocument();
  });
});