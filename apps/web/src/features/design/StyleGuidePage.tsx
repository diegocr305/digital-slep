import { useState } from 'react';
import {
  Alert, AppFooter, AppHeader, Breadcrumb, Button, Card, Chip, DataTable, EmptyState, Fields, FormField, GreetingCard, LinkButton, Pager, QuickAccess, SelectField, Sidebar, StatCard,
  Stepper, StatusChip, Tabs, TextAreaField,
} from '../../components/ui';

/** Guía de estilo viva: muestra los componentes con la apariencia del UI Kit del Gobierno de Chile, para revisar y comparar. */
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mb-8">
    <h2 className="mb-3 text-2xl text-[var(--color-primary)]">{title}</h2>
    {children}
  </section>
);
const Label = ({ children }: { children: React.ReactNode }) => <p className="mb-1 text-xs font-medium uppercase tracking-[0.2em] text-[var(--color-primary)]">{children}</p>;

const ROWS = [
  { id: '1', a: 'María Pérez', b: 'Permiso Administrativo', c: 'APROBADA' },
  { id: '2', a: 'Jorge Soto', b: 'Feriado Legal', c: 'PENDIENTE_JEFATURA' },
  { id: '3', a: 'Ana Rojas', b: 'Permiso Compensatorio', c: 'RECHAZADA' },
];

export function StyleGuidePage() {
  const [tab, setTab] = useState<'a' | 'b' | 'c'>('a');
  const [page, setPage] = useState(1);
  return (
    <div className="bg-[var(--color-bg)]">
      <AppHeader userName="Diego Cabrera Rios" userRole="Administrador de Plataforma" onLogout={() => undefined} notifications={3} />
      <div className="flex flex-col md:flex-row">
        <Sidebar
          open onClose={() => undefined}
          items={[
            { to: '/guia-de-estilo', label: 'Inicio', icon: 'home', section: 'Trabajo diario' }, { to: '/x1', label: 'Movimientos y actas', icon: 'assignment', section: 'Trabajo diario' },
            { to: '/x2', label: 'Permisos y feriados', icon: 'event', section: 'Trabajo diario' }, { to: '/x3', label: 'Gestión de Personas', icon: 'people', section: 'Gestión de Personas' },
            { to: '/x4', label: 'Auditoría', icon: 'history', section: 'Administración' },
          ]}
        />
        <main id="contenido" className="min-w-0 flex-1 p-4 md:p-6">
          <Breadcrumb items={[{ label: 'Inicio', to: '/' }, { label: 'Diseño', to: '/guia-de-estilo' }, { label: 'Guía de estilo' }]} />
          <GreetingCard title="Hola, Diego Cabrera Rios">SLEP Valparaíso · Administrador de Plataforma</GreetingCard>
          <QuickAccess items={[{ to: '/x2', label: 'Permisos y feriados', icon: 'event' }, { to: '/x1', label: 'Movimientos y actas', icon: 'assignment' }, { to: '/x3', label: 'Gestión de Personas', icon: 'people' }, { to: '/x5', label: 'Activos', icon: 'laptop' }]} />
          <h1 className="mb-1 text-[1.75rem] text-[var(--color-ink)]">Guía de estilo</h1>
          <p className="mb-6">Componentes de SLEP Digital con la apariencia del UI Kit v3.0.1 del Gobierno de Chile.</p>

          <Section title="Botones">
            <div className="flex flex-wrap items-end gap-4">
              <div><Label>Primario</Label><Button>Aceptar</Button></div>
              <div><Label>Primario · ícono derecha</Label><Button icon="add_circle">Enviar</Button></div>
              <div><Label>Secundario</Label><Button variant="secondary">Cancelar</Button></div>
              <div><Label>Terciario</Label><Button variant="tertiary">Siguiente</Button></div>
              <div><Label>Peligro</Label><Button variant="danger">Rechazar</Button></div>
              <div><Label>Deshabilitado</Label><Button disabled>Aceptar</Button></div>
              <div><Label>Enlace</Label><LinkButton to="/guia-de-estilo">Ir a la sección</LinkButton></div>
            </div>
          </Section>

          <Section title="Formulario">
            <Card>
              <div className="grid gap-x-6 md:grid-cols-2">
                <FormField label="RUT" description="Descripción de la pregunta (opcional)" defaultValue="12345678-5" hint="Sin puntos ni guión" />
                <SelectField label="Tipo de solicitud" description="Descripción de la pregunta (opcional)" hint="Ayuda para el usuario"><option>Permiso Administrativo</option><option>Feriado Legal</option></SelectField>
                <FormField label="Pregunta con error" defaultValue="Respuesta escrita" error="Ayuda para el usuario" />
                <FormField label="Campo deshabilitado" description="Descripción de la pregunta (opcional)" defaultValue="Respuesta escrita" disabled />
              </div>
              <TextAreaField label="Observaciones" description="Máximo 300 caracteres" hint="Ayuda para el usuario" />
              <fieldset className="mb-4">
                <legend className="font-bold">Label</legend>
                <p className="mb-1 text-sm">Descripción de la pregunta (opcional)</p>
                <label className="mb-1 flex items-center gap-2 font-bold"><input type="checkbox" defaultChecked /> Texto de ejemplo</label>
                <label className="mb-1 flex items-center gap-2 font-bold"><input type="checkbox" /> Texto de ejemplo</label>
                <label className="flex items-center gap-2 font-bold"><input type="radio" name="r" /> Opción única</label>
              </fieldset>
              <div className="mb-4"><label htmlFor="g-file" className="field-label">Adjuntar archivo</label><input id="g-file" type="file" /></div>
              <div className="flex flex-wrap justify-between gap-2">
                <Button variant="secondary">Atrás</Button>
                <div className="flex gap-2"><Button variant="secondary">Guardar avance y salir</Button><Button>Guardar y continuar</Button></div>
              </div>
            </Card>
          </Section>

          <Section title="Chips y estados">
            <div className="flex flex-wrap items-center gap-3">
              <Chip>Escribe algo</Chip><Chip onRemove={() => undefined}>Con botón</Chip>
              <StatusChip status="APROBADA" /><StatusChip status="PENDIENTE_JEFATURA" /><StatusChip status="RECHAZADA" /><StatusChip status="PENDIENTE_GDP" /><StatusChip status="ANULADA" />
            </div>
          </Section>

          <Section title="Alertas">
            <Alert tone="info">Tu sesión terminará en 30 segundos por inactividad.</Alert>
            <Alert tone="warning" title="Alerta" onClose={() => undefined}>Tienes notificaciones pendientes.</Alert>
            <Alert tone="success">Tu firma quedó registrada.</Alert>
            <Alert tone="danger" title="Error">No fue posible guardar los cambios.</Alert>
          </Section>

          <Section title="Pestañas, pasos y paginación">
            <Tabs label="Ejemplo" value={tab} onChange={setTab} tabs={[{ id: 'a', label: 'Solicitudes' }, { id: 'b', label: 'Saldos' }, { id: 'c', label: 'Festivos' }]} />
            <Card>
              <Stepper steps={[{ label: 'Solicitante', state: 'done' }, { label: 'Jefatura directa', state: 'active' }, { label: 'Responsable', state: 'todo' }, { label: 'Gestión de Personas', state: 'todo' }]} />
            </Card>
          </Section>

          <Section title="Tabla">
            <DataTable<(typeof ROWS)[number]>
              caption="Ejemplo" rows={ROWS} rowKey={(r) => r.id}
              columns={[{ header: 'Funcionario/a', cell: (r) => r.a }, { header: 'Tipo', cell: (r) => r.b }, { header: 'Estado', cell: (r) => <StatusChip status={r.c} /> }]}
            />
            <Pager page={page} pageSize={5} total={18} onPage={setPage} />
          </Section>

          <Section title="Cards">
            <div className="grid gap-4 md:grid-cols-3">
              <StatCard label="Solicitudes por firmar" value={12} to="/guia-de-estilo" />
              <Card variant="outline" title="Card con contorno"><p className="text-sm">Contenido de ejemplo.</p></Card>
              <Card variant="filled" title="Card rellena"><p className="text-sm">Contenido de ejemplo.</p></Card>
            </div>
            <Card title="Ficha"><Fields items={[['Funcionario/a', 'María Pérez'], ['Unidad', 'Subdirección de Administración y Finanzas'], ['Período', '31-07-2026 al 14-08-2026'], ['Cantidad', '11 días']]} /></Card>
          </Section>

          <Section title="Estado vacío"><EmptyState title="No se han encontrado resultados">Prueba con otros filtros o escribe a la mesa de ayuda.</EmptyState></Section>
        </main>
      </div>
      <AppFooter />
    </div>
  );
}
