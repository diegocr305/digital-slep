import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ApiError } from '../lib/api';
import { PersonSearch } from './PersonSearch';

interface P { id: string; fullName: string; position?: string }
const PEOPLE: P[] = [{ id: 'a', fullName: 'Mauricio Soto', position: 'Analista' }, { id: 'b', fullName: 'Maura Vera', position: 'Jefa de Área' }];
const search = (rows: P[] = PEOPLE) => vi.fn((q: string) => Promise.resolve(rows.filter((p) => p.fullName.toLowerCase().includes(q.toLowerCase()))));
function Harness({ fn, multi = false, onPicked }: { fn: ReturnType<typeof search>; multi?: boolean; onPicked?: (p: P) => void }) {
  const [sel, setSel] = useState<P | null>(null);
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PersonSearch<P>
        label="Persona" scope="test" search={fn} toHit={(p) => ({ id: p.id, name: p.fullName, detail: p.position })}
        onPick={(p) => { onPicked?.(p); if (!multi) setSel(p); }} selected={!multi && sel ? { name: sel.fullName, detail: sel.position } : null} onClear={() => setSel(null)} clearOnPick={multi}
      />
    </QueryClientProvider>
  );
}
const type = (v: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Persona' }), { target: { value: v } });

describe('buscador de personas', () => {
  it('muestra la lista sola al escribir, con cargo, y se elige con un clic (sin desplegable aparte)', async () => {
    const fn = search();
    render(<Harness fn={fn} />);
    type('ma');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent('Mauricio Soto');
    expect(options[0]).toHaveTextContent('Analista');
    fireEvent.click(options[1]);
    expect(screen.getByText('Maura Vera')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar Maura Vera' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar Maura Vera' }));
    expect(screen.getByRole('combobox', { name: 'Persona' })).toHaveValue('');
  });
  it('no consulta con menos de 2 letras y espera a que se deje de escribir', async () => {
    const fn = search();
    render(<Harness fn={fn} />);
    type('m');
    await new Promise((r) => setTimeout(r, 400));
    expect(fn).not.toHaveBeenCalled();
    type('ma'); type('mau'); type('maur');
    await screen.findByRole('option', { name: /Mauricio/ });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('maur');
  });
  it('se maneja con el teclado: flechas, Enter y Escape', async () => {
    const fn = search();
    const picked = vi.fn();
    render(<Harness fn={fn} onPicked={picked} />);
    const box = screen.getByRole('combobox', { name: 'Persona' });
    type('ma');
    await screen.findAllByRole('option');
    expect(box).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box).toHaveAttribute('aria-expanded', 'false');
    type('mau'); // al seguir escribiendo vuelve a abrir
    await screen.findByRole('option', { name: /Mauricio/ });
    type('ma');
    const opts = await screen.findAllByRole('option');
    expect(opts[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[1].id);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(picked).toHaveBeenCalledWith(PEOPLE[1]);
  });
  it('avisa cuando nadie coincide', async () => {
    render(<Harness fn={search()} />);
    type('zzz');
    expect(await screen.findByText('No hay personas que coincidan con «zzz».')).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });
  it('para elegir a varias personas seguidas se limpia tras cada elección', async () => {
    const picked = vi.fn();
    render(<Harness fn={search()} multi onPicked={picked} />);
    type('mau');
    fireEvent.click(await screen.findByRole('option', { name: /Mauricio/ }));
    expect(screen.getByRole('combobox', { name: 'Persona' })).toHaveValue('');
    type('maura');
    fireEvent.click(await screen.findByRole('option', { name: /Maura Vera/ }));
    await waitFor(() => expect(picked).toHaveBeenCalledTimes(2));
  });
  it('si el servidor falla lo informa', async () => {
    const fn = vi.fn(() => Promise.reject(new ApiError(409, { message: 'Sin acceso' })));
    render(<Harness fn={fn as never} />);
    type('ma');
    expect(await screen.findByRole('alert')).toHaveTextContent('Sin acceso');
  });
});