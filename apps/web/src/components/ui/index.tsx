import { ButtonHTMLAttributes, ReactNode, forwardRef, useId } from 'react';
import { Link, NavLink } from 'react-router-dom';

/* Componentes base. Toda la apariencia sale de tokens.css; las páginas no llevan estilos propios. */

export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  const styles = {
    primary: 'bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)]',
    secondary: 'bg-white text-[var(--color-primary)] border border-[var(--color-primary)] hover:bg-[#eef5fc]',
    danger: 'bg-[var(--color-danger)] text-white',
  }[variant];
  return <button {...p} className={`min-h-[var(--target-min)] rounded-[var(--radius)] px-4 font-semibold disabled:opacity-50 ${styles} ${className}`} />;
}

export const FormField = forwardRef<HTMLInputElement, { label: string; error?: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>>(
  function FormField({ label, error, hint, ...input }, ref) {
    const id = useId();
    return (
      <div className="mb-3">
        <label htmlFor={id} className="mb-1 block text-sm font-semibold text-[var(--color-ink)]">{label}</label>
        <input ref={ref} id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined}
          {...input} className="min-h-[var(--target-min)] w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-white px-3" />
        {hint && !error && <p id={`${id}-h`} className="mt-1 text-sm text-[var(--color-muted)]">{hint}</p>}
        {error && <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{error}</p>}
      </div>
    );
  },
);

const CHIP: Record<string, string> = {
  success: 'bg-[#e3f5ec] text-[var(--color-success)]',
  warning: 'bg-[#fff3d6] text-[var(--color-warning)]',
  danger: 'bg-[#fde8e6] text-[var(--color-danger)]',
  info: 'bg-[#e4effa] text-[var(--color-info)]',
  neutral: 'bg-[#eceff3] text-[var(--color-ink)]',
};
const STATUS_TONE: Record<string, string> = {
  DISPONIBLE: 'success', ASIGNADO: 'info', EN_REVISION: 'warning', EN_REPARACION: 'warning', NO_OPERATIVO: 'danger', BAJA: 'neutral',
  BORRADOR: 'neutral', LISTO_PARA_FIRMA: 'info', FIRMADO: 'success', OBSERVADO: 'warning', ANULADO: 'danger', SIMULADO: 'warning',
};
/** El estado siempre se muestra con texto, no solo con color. */
export function StatusChip({ status }: { status: string }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-sm font-semibold ${CHIP[STATUS_TONE[status] ?? 'neutral']}`}>{status.replaceAll('_', ' ')}</span>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius)] border border-dashed border-[var(--color-border)] bg-white p-8 text-center">
      <p className="text-lg font-semibold text-[var(--color-ink)]">{title}</p>
      {children && <p className="mt-1 text-[var(--color-muted)]">{children}</p>}
    </div>
  );
}

export interface Column<T> { header: string; cell: (row: T) => ReactNode }
export function DataTable<T>({ caption, columns, rows, rowKey }: { caption: string; columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string }) {
  if (!rows.length) return <EmptyState title="Sin resultados" />;
  return (
    <div className="overflow-x-auto rounded-[var(--radius)] bg-white shadow-[var(--shadow-card)]">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-[#eef1f6] text-[var(--color-ink)]">
          <tr>{columns.map((c) => <th key={c.header} scope="col" className="px-3 py-2">{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className="border-t border-[var(--color-border)]">
              {columns.map((c) => <td key={c.header} className="px-3 py-2">{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Ruta de navegación" className="mb-3 text-sm text-[var(--color-muted)]">
      <ol className="flex flex-wrap gap-1">
        {items.map((i, idx) => (
          <li key={i.label}>
            {i.to ? <Link className="underline" to={i.to}>{i.label}</Link> : <span aria-current="page">{i.label}</span>}
            {idx < items.length - 1 && <span aria-hidden> / </span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AppHeader({ userName, onLogout, onMenu }: { userName?: string; onLogout?: () => void; onMenu?: () => void }) {
  return (
    <header className="bg-[var(--color-ink)] text-white">
      <div className="h-1 bg-[var(--color-accent)]" aria-hidden />
      <div className="flex items-center gap-3 px-4 py-3">
        {onMenu && <button onClick={onMenu} aria-label="Abrir menú" className="min-h-[var(--target-min)] min-w-[var(--target-min)] md:hidden">☰</button>}
        <img src="/logos/slep-valparaiso.png" alt="Servicio Local de Educación Pública Valparaíso | Juan Fernández" className="h-10 rounded bg-white px-2 py-1" />
        <div className="flex-1">
          <p className="text-xs uppercase tracking-wide opacity-80">Gobierno de Chile</p>
          <p className="text-lg font-bold leading-tight">SLEP Digital Valparaíso</p>
        </div>
        {userName && (
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">{userName}</span>
            <button onClick={onLogout} className="min-h-[var(--target-min)] rounded border border-white/60 px-3">Cerrar sesión</button>
          </div>
        )}
      </div>
    </header>
  );
}

export function Sidebar({ items, open, onClose }: { items: { to: string; label: string }[]; open: boolean; onClose: () => void }) {
  return (
    <nav aria-label="Principal" className={`${open ? 'block' : 'hidden'} w-full shrink-0 bg-white p-3 shadow-[var(--shadow-card)] md:block md:w-60`}>
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.to}>
            <NavLink to={i.to} onClick={onClose} className={({ isActive }) => `block min-h-[var(--target-min)] rounded px-3 py-2.5 ${isActive ? 'bg-[#e4effa] font-semibold text-[var(--color-primary)]' : 'text-[var(--color-ink)] hover:bg-[#f3f5f8]'}`}>
              {i.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
