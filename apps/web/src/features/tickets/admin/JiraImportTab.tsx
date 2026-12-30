import { useState } from 'react';
import { Alert, Card, SelectField, TextAreaField } from '../../../components/ui';
import { EtlUpload } from '../../planning/EtlUpload';
import type { AdminQueue } from './adminTypes';

interface Row { tipo: string; tickets: number }

/**
 * Importar a la cola los tickets de un CSV exportado de Jira (solo administración de la plataforma). Primero una vista previa y, si no hay errores, se importa.
 * Cada ticket recibe un código correlativo; los correos automáticos se omiten y las claves provisorias y los RUN se ocultan, salvo que se indique otra cosa.
 */
export function JiraImportTab({ q }: { q: AdminQueue }) {
  const [agentes, setAgentes] = useState('');
  const [spam, setSpam] = useState(false);
  const [rut, setRut] = useState<'enmascarar' | 'completo'>('enmascarar');
  const query = `&cola=${encodeURIComponent(q.code)}${agentes.trim() ? `&agentes=${encodeURIComponent(agentes.trim())}` : ''}${spam ? '&spam=1' : ''}${rut === 'completo' ? '&rut=completo' : ''}`;
  return (
    <>
      <Card title="Importar tickets de Jira">
        <p className="mb-3 text-sm text-[var(--color-muted)]">
          Los tickets se guardan en la cola <strong>{q.name}</strong> con un código correlativo (MA-año-número), según su fecha de creación, y conservan sus fechas, comentarios y autores. Los que estaban finalizados quedan cerrados.
          Repetir la importación no duplica: se omiten los que ya estaban. No se envían correos.
        </p>
        <TextAreaField
          label="Asignación de agentes (opcional): una línea por persona, «Nombre en Jira = correo institucional»" value={agentes} onChange={(e) => setAgentes(e.target.value)} rows={4}
          placeholder={'Nombre Apellido en Jira = nombre.apellido@slepvalparaiso.cl'}
        />
        <p className="mb-3 text-xs text-[var(--color-muted)]">Varios nombres pueden apuntar a la misma persona. La vista previa avisa qué agentes de Jira no tienen cuenta; sus tickets quedan sin asignar.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <SelectField label="RUN dentro de los textos" value={rut} onChange={(e) => setRut(e.target.value as typeof rut)}>
            <option value="enmascarar">Ocultar (recomendado)</option><option value="completo">Conservar completos</option>
          </SelectField>
          <label className="flex items-start gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="mt-1" checked={spam} onChange={(e) => setSpam(e.target.checked)} />
            <span>Incluir también los correos automáticos (boletines, notificaciones)</span>
          </label>
        </div>
        <Alert tone="info">Las claves provisorias que aparezcan en los textos (por ejemplo «Clave provisoria: …») siempre se reemplazan por «[oculta]».</Alert>
      </Card>
      <EtlUpload<Row>
        endpoint="/ticket-admin/import-jira" query={query} accept=".csv,text/csv" label="Archivo CSV exportado de Jira"
        hint="Exporte desde Jira con todos los campos (CSV). Primero se muestra una vista previa con el resumen y los avisos."
        confirmText="Se crearán los tickets en la mesa de ayuda con códigos correlativos. ¿Continuar?" invalidate={[['tickets']]}
        summaryText={(s) => `${s.tickets} ticket(s) nuevo(s) de ${s.total} filas (${s.spam} correos automáticos omitidos, ${s.existing} ya importados). ${s.messages} mensajes, ${s.newRequesters} solicitantes nuevos (cuentas inactivas), ${s.matchedAgents} con agente asignado.`}
        rowKey={(r) => r.tipo}
        columns={[{ header: 'Tipo de solicitud asignado', cell: (r) => r.tipo }, { header: 'Tickets', cell: (r) => r.tickets }]}
      />
    </>
  );
}
