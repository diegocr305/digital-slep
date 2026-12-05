import { Breadcrumb, PageTitle } from '../../components/ui';
import { EtlUpload } from './EtlUpload';

interface Row { key: string; school: string; director: string; startYear: number; status: string; indicators: number; verifiers: number; action: string }

export function AdpImportPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Cargar convenios ADP EE' }]} />
      <PageTitle>Cargar convenios ADP de directores</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Carga la base de convenios de la unidad (Excel, hoja CONVENIO). Conviene cargar antes el directorio de establecimientos.
        Los convenios que ya existen no se modifican, así que se puede repetir.
      </p>
      <EtlUpload<Row>
        endpoint="/planning/adp-ee/import" accept=".xlsx" label="Base de convenios (Excel)"
        hint="Cada fila es un medio de verificación; se agrupan en convenio, indicador y medio. Se avisa de ponderaciones que no suman 100 %, metas vacías y vigencias atípicas."
        confirmText="Se crearán los convenios nuevos con sus indicadores y medios de verificación. ¿Continuar?" invalidate={[['planning']]}
        summaryText={(s) => `${s.agreements} convenios, ${s.indicators} indicadores, ${s.verifiers} medios de verificación: ${s.crear} por crear, ${s.existentes} ya existentes.`}
        rowKey={(r) => r.key}
        columns={[
          { header: 'Convenio', cell: (r) => r.key }, { header: 'Establecimiento', cell: (r) => r.school }, { header: 'Director/a', cell: (r) => r.director },
          { header: 'Indicadores', cell: (r) => r.indicators }, { header: 'Medios', cell: (r) => r.verifiers },
          { header: 'Estado', cell: (r) => (r.status === 'CERRADO' ? 'Cerrado' : 'En seguimiento') }, { header: 'Acción', cell: (r) => (r.action === 'crear' ? 'Crear' : 'Ya existe') },
        ]}
      />
    </>
  );
}
