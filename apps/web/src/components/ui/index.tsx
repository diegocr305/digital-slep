import { ButtonHTMLAttributes, ReactNode, forwardRef, useEffect, useId, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Icon, IconName } from './icons';
import { STATUS, Tone, statusLabel } from './status';

export { statusLabel } from './status';
export { Icon } from './icons';
export type { IconName } from './icons';

/*
 * Componentes base de SLEP Digital, con la forma del UI Kit v3.0.1 del Gobierno de Chile:
 * botones rectangulares con ícono ⊕, campos con etiqueta fija y ayuda en negrita, chips en píldora,
 * alertas con borde de color, tablas con encabezado azul, paginación, pestañas y estructura (encabezado, menú, pie).
 * Los colores y medidas salen de styles/tokens.css; las clases de botón y campo, de styles/index.css.
 */

// ------------------------------------------------------------------ botones
type Variant = 'primary' | 'secondary' | 'tertiary' | 'danger';
/** Clases del kit para un botón; sirve también para enlaces que parecen botón. */
export const buttonClass = (variant: Variant = 'primary', extra = '') => `btn btn-${variant} ${extra}`.trim();
/** Por defecto los botones llevan el ícono ⊕ del kit; `icon={null}` lo quita. Los de peligro no llevan ícono. */
const defaultIcon = (v: Variant): IconName | null => (v === 'danger' ? null : 'add_circle');

export function Button({ variant = 'primary', icon, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: IconName | null }) {
  const ic = icon === undefined ? defaultIcon(variant) : icon;
  return <button {...p} className={buttonClass(variant, className)}>{children}{ic && <Icon name={ic} />}</button>;
}

export function LinkButton({ to, variant = 'primary', icon, className = '', children }: { to: string; variant?: Variant; icon?: IconName | null; className?: string; children: ReactNode }) {
  const ic = icon === undefined ? defaultIcon(variant) : icon;
  return <Link to={to} className={buttonClass(variant, className)}>{children}{ic && <Icon name={ic} />}</Link>;
}

// ------------------------------------------------------------------ campos de formulario
function Help({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (error) return <p id={`${id}-e`} role="alert" className="field-help text-[var(--color-danger)]">{error}</p>;
  return hint ? <p id={`${id}-h`} className="field-help">{hint}</p> : null;
}
const describedBy = (id: string, error?: string, hint?: string) => (error ? `${id}-e` : hint ? `${id}-h` : undefined);

export const FormField = forwardRef<HTMLInputElement, { label: string; description?: string; error?: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>>(
  function FormField({ label, description, error, hint, ...input }, ref) {
    const id = useId();
    return (
      <div className="field mb-4">
        <label htmlFor={id} className={`field-label ${error ? 'text-[var(--color-danger)]' : ''}`}>{label}</label>
        {description && <p className="field-desc">{description}</p>}
        <input ref={ref} id={id} aria-invalid={!!error} aria-describedby={describedBy(id, error, hint)} {...input} className="field-control" />
        <Help id={id} error={error} hint={hint} />
      </div>
    );
  },
);

export const SelectField = forwardRef<HTMLSelectElement, { label: string; description?: string; error?: string; hint?: string; children: ReactNode } & React.SelectHTMLAttributes<HTMLSelectElement>>(
  function SelectField({ label, description, error, hint, children, ...select }, ref) {
    const id = useId();
    return (
      <div className="field mb-4">
        <label htmlFor={id} className={`field-label ${error ? 'text-[var(--color-danger)]' : ''}`}>{label}</label>
        {description && <p className="field-desc">{description}</p>}
        <div className="relative">
          <select ref={ref} id={id} aria-invalid={!!error} aria-describedby={describedBy(id, error, hint)} {...select} className="field-control">{children}</select>
          <Icon name="expand_more" size={24} className="pointer-events-none absolute right-2 top-3 text-[var(--color-text)]" />
        </div>
        <Help id={id} error={error} hint={hint} />
      </div>
    );
  },
);

export const TextAreaField = forwardRef<HTMLTextAreaElement, { label: string; description?: string; error?: string; hint?: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextAreaField({ label, description, error, hint, ...ta }, ref) {
    const id = useId();
    return (
      <div className="field mb-4">
        <label htmlFor={id} className={`field-label ${error ? 'text-[var(--color-danger)]' : ''}`}>{label}</label>
        {description && <p className="field-desc">{description}</p>}
        <textarea ref={ref} id={id} rows={3} aria-invalid={!!error} aria-describedby={describedBy(id, error, hint)} {...ta} className="field-control" />
        <Help id={id} error={error} hint={hint} />
      </div>
    );
  },
);

// ------------------------------------------------------------------ chips y alertas
/** Chip "default" del kit: píldora de color suave con texto en negrita. El estado siempre se muestra con texto. */
const CHIP: Record<Tone, string> = {
  success: 'bg-[#e8f5e9] text-[#1b5e20]',
  warning: 'bg-[#fbe9e7] text-[#bf360c]',
  danger: 'bg-[#ffebef] text-[#be0a1f]',
  info: 'bg-[#e3f2fd] text-[#0d47a1]',
  neutral: 'bg-[#e0e0e0] text-[#373737]',
};
export function StatusChip({ status }: { status: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-bold ${CHIP[STATUS[status]?.tone ?? 'neutral']}`}>{statusLabel(status)}</span>;
}
/** Chip con contorno azul (filtros, categorías). */
export function Chip({ children, onRemove, label }: { children: ReactNode; onRemove?: () => void; label?: string }) {
  return (
    <span className="inline-flex min-h-[29px] items-center gap-1 rounded-full border border-[var(--color-primary)] bg-white px-3 text-sm font-bold text-[var(--color-primary)]">
      {children}
      {onRemove && <button type="button" onClick={onRemove} aria-label={label ?? 'Quitar'} className="inline-flex"><Icon name="close" size={16} /></button>}
    </span>
  );
}

const ALERT: Record<Tone, { border: string; icon: IconName; color: string }> = {
  info: { border: 'border-[#2196f3]', icon: 'info', color: 'text-[#2196f3]' },
  warning: { border: 'border-[#ff5722]', icon: 'warning', color: 'text-[#ff5722]' },
  success: { border: 'border-[#4caf50]', icon: 'check_circle', color: 'text-[#388e3c]' },
  danger: { border: 'border-[#f44336]', icon: 'error', color: 'text-[#f44336]' },
  neutral: { border: 'border-[#757575]', icon: 'info', color: 'text-[#373737]' },
};
/** Alerta del kit: borde de color, ícono a la izquierda y cierre opcional. "danger" y "warning" se anuncian a lectores de pantalla. */
export function Alert({ tone = 'info', title, children, onClose }: { tone?: Tone; title?: string; children: ReactNode; onClose?: () => void }) {
  const live = tone === 'danger' || tone === 'warning';
  const a = ALERT[tone];
  return (
    <div role={live ? 'alert' : 'status'} className={`mb-4 flex items-start gap-3 rounded border-2 bg-white p-3 shadow-sm ${a.border}`}>
      <Icon name={a.icon} size={26} className={`mt-0.5 ${a.color}`} />
      <div className="min-w-0 flex-1 text-[var(--color-text)]">
        {title && <p className="font-medium">{title}</p>}
        <div className="text-sm">{children}</div>
      </div>
      {onClose && <button type="button" onClick={onClose} aria-label="Cerrar aviso" className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center"><Icon name="close" /></button>}
    </div>
  );
}

// ------------------------------------------------------------------ contenido
export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[1.75rem] text-[var(--color-ink)]">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Card del kit: blanca, bordes redondeados, borde suave y sombra leve. */
export function Card({ title, children, className = '', variant = 'elevated' }: { title?: ReactNode; children: ReactNode; className?: string; variant?: 'elevated' | 'outline' | 'filled' }) {
  const v = { elevated: 'bg-white border-[var(--color-card-border)] shadow-[var(--shadow-card)]', outline: 'bg-white border-[var(--color-card-border)]', filled: 'bg-[#f2f2f2] border-transparent' }[variant];
  return (
    <section className={`mb-4 rounded-[var(--radius-card)] border p-5 ${v} ${className}`}>
      {title && <h2 className="mb-3 text-xl text-[var(--color-text)]">{title}</h2>}
      {children}
    </section>
  );
}

/** Pares etiqueta/valor (ficha de un registro). */
export function Fields({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-sm text-[var(--color-muted)]">{k}</dt>
          <dd className="font-medium text-[var(--color-text)]">{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Card "cifra" del kit: título, valor grande y, si corresponde, enlace. */
export function StatCard({ label, value, to }: { label: string; value: number | string; to?: string }) {
  const body = (
    <>
      <span className="block text-sm text-[var(--color-muted)]">{label}</span>
      <span className="block text-4xl font-bold text-[var(--color-ink)]">{value}</span>
    </>
  );
  const cls = 'block rounded-[var(--radius-card)] border border-[var(--color-card-border)] bg-white p-4 shadow-[var(--shadow-card)]';
  return to ? <Link to={to} className={`${cls} no-underline hover:border-[var(--color-primary)]`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Estado vacío del kit: carpeta con marca de error, título azul y texto de ayuda. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--color-card-border)] bg-white p-8 text-center">
      <svg width="132" height="104" viewBox="0 0 132 104" fill="none" aria-hidden="true" className="mx-auto mb-4">
        <path d="M16 30h30l8 10h52v50H16z" stroke="#0f69c4" strokeWidth="3" strokeLinejoin="round" />
        <path d="M24 56l78-8 6 38H24z" stroke="#0f69c4" strokeWidth="3" strokeLinejoin="round" />
        <path d="M84 8h30a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-9l-6 7-6-7h-9a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8z" stroke="#d32f2f" strokeWidth="3" />
        <path d="M94 17l10 10m0-10L94 27" stroke="#d32f2f" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <p className="font-[var(--font-heading)] text-xl text-[var(--color-primary)]">{title}</p>
      {children && <p className="mt-2 text-[var(--color-text)]">{children}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ tabla y paginación
export interface Column<T> { header: string; cell: (row: T) => ReactNode }
export function DataTable<T>({ caption, columns, rows, rowKey }: { caption: string; columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string }) {
  if (!rows.length) return <EmptyState title="Sin resultados" />;
  return (
    <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-[var(--color-card-border)] bg-white">
      <table className="tabla w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>{columns.map((c) => <th key={c.header} scope="col">{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {columns.map((c) => <td key={c.header}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Páginas visibles: primera, vecinas de la actual y última, con puntos suspensivos entre medio. */
export function pageWindow(page: number, pages: number): (number | '…')[] {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((n, i) => { if (i && n - sorted[i - 1] > 1) out.push('…'); out.push(n); });
  return out;
}
/** Paginación del kit: "Mostrando a - b de N", flechas y números (la actual en azul). */
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const arrow = 'inline-flex h-8 w-8 items-center justify-center rounded-sm bg-[#f0f0f0] text-[var(--color-text)] disabled:text-[#b0b0b0]';
  return (
    <nav aria-label="Paginación" className="mt-3 flex flex-wrap items-center justify-end gap-3 text-sm">
      <span>Mostrando <strong>{from} - {to}</strong> de {total}</span>
      <button type="button" aria-label="Anterior" className={arrow} disabled={page <= 1} onClick={() => onPage(page - 1)}><Icon name="chevron_left" /></button>
      {pageWindow(page, pages).map((n, i) => n === '…'
        ? <span key={`e${i}`} aria-hidden>…</span>
        : n === page
          ? <span key={n} aria-current="page" className="inline-flex h-8 min-w-8 items-center justify-center rounded-sm bg-[var(--color-primary)] px-2 font-medium text-white">{n}</span>
          : <button key={n} type="button" aria-label={`Página ${n}`} onClick={() => onPage(n)} className="min-w-8 border-b border-[var(--color-primary)] px-1 text-[var(--color-primary)]">{n}</button>)}
      <button type="button" aria-label="Siguiente" className={arrow} disabled={page >= pages} onClick={() => onPage(page + 1)}><Icon name="chevron_right" /></button>
    </nav>
  );
}

// ------------------------------------------------------------------ pestañas y pasos
/** Pestañas del kit: subrayado azul grueso en la activa. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="tabs mb-4 bg-white">
      {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className="tab">{t.label}</button>)}
    </div>
  );
}

/** Stepper del kit: círculos con visto para los pasos completados, azul lleno el activo y contorno los pendientes. */
export function Stepper({ steps }: { steps: { label: string; state: 'done' | 'active' | 'todo' | 'failed' }[] }) {
  return (
    <ol className="mb-4 flex items-start" aria-label="Pasos de la firma">
      {steps.map((s, i) => (
        <li key={s.label} className="flex flex-1 flex-col items-center text-center" aria-current={s.state === 'active' ? 'step' : undefined}>
          <div className="flex w-full items-center">
            <span className={`h-1 flex-1 ${i === 0 ? 'bg-transparent' : s.state === 'todo' ? 'bg-[#a1d2ff]' : 'bg-[var(--color-primary)]'}`} />
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 font-[var(--font-heading)] text-lg ${
              s.state === 'done' ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                : s.state === 'active' ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                  : s.state === 'failed' ? 'border-[var(--color-danger)] bg-[var(--color-danger)] text-white'
                    : 'border-[var(--color-primary)] bg-white text-[var(--color-primary)]'}`}>
              {s.state === 'done' ? <Icon name="check" size={24} /> : s.state === 'failed' ? <Icon name="close" size={22} /> : i + 1}
            </span>
            <span className={`h-1 flex-1 ${i === steps.length - 1 ? 'bg-transparent' : s.state === 'done' ? 'bg-[var(--color-primary)]' : 'bg-[#a1d2ff]'}`} />
          </div>
          <span className="mt-1 text-sm font-medium">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------ estructura: migas, accesibilidad, encabezado, menú, pie
const FONT_STEPS = [100, 112.5, 125, 150];
/** Botones de accesibilidad del kit: contraste alto y tamaño de texto (A- / A+). Se recuerdan en el navegador. */
export function AccessibilityTools() {
  const [step, setStep] = useState(() => Number(localStorage.getItem('slep.fontStep') ?? 0));
  const [contrast, setContrast] = useState(() => localStorage.getItem('slep.contrast') === '1');
  useEffect(() => {
    document.documentElement.style.fontSize = `${FONT_STEPS[step] ?? 100}%`;
    localStorage.setItem('slep.fontStep', String(step));
  }, [step]);
  useEffect(() => {
    document.documentElement.classList.toggle('contraste', contrast);
    localStorage.setItem('slep.contrast', contrast ? '1' : '0');
  }, [contrast]);
  const b = 'inline-flex h-10 w-10 items-center justify-center rounded border border-[var(--color-text)] bg-white font-bold text-[var(--color-text)] disabled:border-[#c7c7c7] disabled:bg-[#e0e0e0] disabled:text-[#8f8f8f]';
  return (
    <div className="flex gap-2" role="group" aria-label="Accesibilidad">
      <button type="button" className={b} aria-pressed={contrast} aria-label="Alto contraste" onClick={() => setContrast(!contrast)}><Icon name="contrast" /></button>
      <button type="button" className={b} aria-label="Reducir tamaño del texto" disabled={step <= 0} onClick={() => setStep(step - 1)}>A<sup>−</sup></button>
      <button type="button" className={b} aria-label="Aumentar tamaño del texto" disabled={step >= FONT_STEPS.length - 1} onClick={() => setStep(step + 1)}>A+</button>
    </div>
  );
}

/** Migas de pan sobre el contenido, con las herramientas de accesibilidad a la derecha. */
export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] bg-white px-4 py-2">
      <nav aria-label="Ruta de navegación" className="text-sm">
        <ol className="flex flex-wrap items-center gap-1">
          {items.map((i, idx) => (
            <li key={i.label} className="flex items-center gap-1">
              {i.to ? <Link className="text-[var(--color-muted)] underline" to={i.to}>{i.label}</Link> : <span aria-current="page" className="font-bold text-[var(--color-text)]">{i.label}</span>}
              {idx < items.length - 1 && <Icon name="chevron_right" size={18} />}
            </li>
          ))}
        </ol>
      </nav>
      <AccessibilityTools />
    </div>
  );
}

export const APP_VERSION = '1.0.0';
const initialsOf = (name?: string) => (name ?? '').split(/\s+/).filter(Boolean).filter((_, i, a) => i === 0 || i === a.length - 1).map((w) => w[0]).join('').toUpperCase() || '?';

/** Franja azul y roja de la identidad institucional (mitad y mitad), arriba del encabezado y del pie. */
export function TopStripe() {
  return <div className="flex h-1.5" aria-hidden><span className="w-1/2 bg-[#0f69c4]" /><span className="w-1/2 bg-[#e4332c]" /></div>;
}

/** Logotipo de Valparaíso en versión blanca, para fondos azul marino. */
export function BrandLogo({ className = 'h-9' }: { className?: string }) {
  return <img src="/logos/slep-valparaiso-blanco.png" alt="Servicio Local de Educación Pública Valparaíso | Juan Fernández" className={`${className} w-auto`} />;
}

const roundBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#1e5bb8] text-white hover:bg-[#2a6fd6]';

/** Encabezado de producto: franja, logotipo blanco sobre azul marino, persona conectada con su perfil, campana y salida. */
export function AppHeader({ userName, userRole, onLogout, onMenu, notifications = 0, notificationsTo = '/pendientes' }: { userName?: string; userRole?: string; onLogout?: () => void; onMenu?: () => void; notifications?: number; notificationsTo?: string }) {
  return (
    <header className="bg-[var(--color-nav)] text-white">
      <TopStripe />
      <div className="flex items-center gap-4 px-4 py-2">
        {onMenu && <button onClick={onMenu} aria-label="Abrir menú" className="inline-flex min-h-[var(--target-min)] min-w-[var(--target-min)] items-center justify-center md:hidden"><Icon name="menu" size={28} /></button>}
        <BrandLogo />
        <div className="flex-1" />
        {userName && (
          <>
            <div className="hidden text-right leading-tight sm:block">
              <p className="font-bold">{userName}</p>
              {userRole && <p className="text-xs uppercase tracking-wide text-white/70">{userRole}</p>}
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-avatar)] font-bold sm:hidden" aria-hidden>{initialsOf(userName)}</span>
            <Link to={notificationsTo} aria-label={notifications ? `Tienes ${notifications} pendientes` : 'Sin pendientes'} className={`${roundBtn} relative`}>
              <Icon name="bell" size={22} />
              {notifications > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e53935] px-1 text-xs font-bold text-white">{notifications > 99 ? '99+' : notifications}</span>}
            </Link>
            {/* Salida claramente identificada: ícono y texto visible «Cerrar sesión» (en pantallas angostas queda el ícono, con su nombre accesible). */}
            <button type="button" onClick={onLogout} aria-label="Cerrar sesión" title="Cerrar sesión" className="inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-full bg-[#1e5bb8] px-2.5 text-white hover:bg-[#2a6fd6] md:px-4">
              <Icon name="logout" size={22} />
              <span className="hidden text-sm font-bold md:inline">Cerrar sesión</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}

/** Encabezado público (verificación): misma identidad, sin persona conectada. */
export function PublicHeader({ title }: { title?: string }) {
  return (
    <header className="bg-[var(--color-nav)] text-white">
      <TopStripe />
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
        <BrandLogo className="h-10" />
        <p className="border-l border-white/30 pl-4 text-lg font-bold">{title ?? 'SLEP Digital'}</p>
      </div>
    </header>
  );
}

export interface NavItem { to: string; label: string; icon?: IconName; section?: string }
/** Menú lateral por secciones. La opción activa va en azul con borde rojo; "Contraer" deja solo los íconos. */
export function Sidebar({ items, open, onClose }: { items: NavItem[]; open: boolean; onClose: () => void }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('slep.menu') === '0');
  useEffect(() => { localStorage.setItem('slep.menu', collapsed ? '0' : '1'); }, [collapsed]);
  const sections: { name?: string; items: NavItem[] }[] = [];
  for (const i of items) {
    const last = sections[sections.length - 1];
    if (last && last.name === i.section) last.items.push(i); else sections.push({ name: i.section, items: [i] });
  }
  return (
    <nav aria-label="Principal" className={`${open ? 'flex' : 'hidden'} w-full shrink-0 flex-col bg-[var(--color-nav)] p-3 text-white md:flex md:min-h-[70vh] ${collapsed ? 'md:w-[72px]' : 'md:w-64'}`}>
      <div className="flex-1">
        {sections.map((s, n) => (
          <div key={s.name ?? n} className="mb-3">
            {s.name && !collapsed && <p className="mb-1 px-3 text-xs font-bold uppercase tracking-wider text-white/60">{s.name}</p>}
            <ul className="space-y-1">
              {s.items.map((i) => (
                <li key={i.to}>
                  <NavLink to={i.to} onClick={onClose} title={collapsed ? i.label : undefined}
                    className={({ isActive }) => `flex min-h-[var(--target-min)] items-center gap-3 rounded-[4px] border-l-4 px-3 py-2 text-white no-underline ${collapsed ? 'justify-center' : ''} ${isActive ? 'border-[#e4332c] bg-[#1565d8] font-bold' : 'border-transparent hover:bg-white/10'}`}>
                    {i.icon && <Icon name={i.icon} size={22} />}
                    <span className={collapsed ? 'sr-only' : ''}>{i.label}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setCollapsed(!collapsed)} aria-pressed={collapsed} className={`hidden min-h-[var(--target-min)] items-center gap-2 border-t border-white/20 px-3 text-sm md:flex ${collapsed ? 'justify-center' : ''}`}>
        <Icon name={collapsed ? 'chevron_right' : 'chevron_left'} size={22} />
        <span className={collapsed ? 'sr-only' : ''}>Contraer</span>
      </button>
    </nav>
  );
}

/** Pie institucional: franja, bloque del Gobierno, soporte, contacto y marco normativo; barra inferior con versión. */
export function AppFooter() {
  const h = 'mb-2 text-xs font-bold uppercase tracking-wider text-[#b9c4ec]';
  return (
    <footer className="mt-8 bg-[var(--color-nav)] text-white">
      <TopStripe />
      <div className="mx-auto grid max-w-6xl gap-8 px-6 py-8 text-sm md:grid-cols-[auto_1fr_1fr_1fr]">
        <img src="/logos/slep-gobierno.png" alt="Gobierno de Chile, Ministerio de Educación" className="h-28 w-auto" />
        <div>
          <p className={h}>Soporte del sistema</p>
          <p className="font-bold">Desarrollado por SLEP Valparaíso</p>
          <p className="font-bold">Área de Tecnología e Informática</p>
        </div>
        <div>
          <p className={h}>Contacto</p>
          <p>Blanco 937, 2° piso, Valparaíso</p>
          <p><a href="mailto:tecnologia@slepvalparaiso.cl" className="text-white underline">tecnologia@slepvalparaiso.cl</a></p>
          <p>Lun-Jue: 9:00-14:00 / 15:00-17:00</p>
          <p>Vie: 9:00-14:00</p>
        </div>
        <div>
          <p className={h}>Marco normativo</p>
          <p>Firma electrónica simple conforme a la Ley N° 19.799. Procedimiento de entrega de equipos, REX 5339/2026.</p>
          <p className="mt-2"><Link to="/verificar" className="text-white underline">Verificar un documento con su código</Link></p>
        </div>
      </div>
      <div className="bg-[#1b2559]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-6 py-3 text-xs text-white/80">
          <span>© {new Date().getFullYear()} SLEP Valparaíso · SLEP Digital. Todos los derechos reservados.</span>
          <span className="font-bold">Versión {APP_VERSION}</span>
        </div>
      </div>
    </footer>
  );
}

/** Saludo de la página de inicio: tarjeta con borde rojo a la izquierda. */
export function GreetingCard({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="mb-6 rounded-[4px] border-l-4 border-[#e4332c] bg-white p-4 shadow-[var(--shadow-card)]">
      <h1 className="text-xl font-bold text-[var(--color-ink)]">{title}</h1>
      {children && <p className="text-sm text-[var(--color-muted)]">{children}</p>}
    </section>
  );
}

/** Accesos rápidos: tarjetas con ícono y nombre, una por módulo disponible para la persona. */
export function QuickAccess({ items }: { items: NavItem[] }) {
  return (
    <section aria-labelledby="accesos" className="mb-6">
      <h2 id="accesos" className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--color-muted)]">Accesos rápidos</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((i) => (
          <li key={i.to}>
            <Link to={i.to} className="flex min-h-[56px] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--color-card-border)] bg-white px-4 py-3 font-bold text-[var(--color-ink)] no-underline shadow-[var(--shadow-card)] hover:border-[var(--color-primary)]">
              {i.icon && <Icon name={i.icon} size={24} className="text-[var(--color-primary)]" />}
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}