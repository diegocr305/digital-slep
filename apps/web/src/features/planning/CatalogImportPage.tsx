import { Breadcrumb, Button, PageTitle } from '../../components/ui';
import { downloadFile } from '../../lib/api';
import { EtlUpload } from './EtlUpload';
interface Row { code: string; instrument: string; title: string; indicators: number; history: number; action: string; newIndicators: number }
const ACTION: Record<string, string> = { crear: 'Crear', agregar: 'Actualizar y agregar indicadores', actualizar: 'Actualizar fichas' };
export function CatalogImportPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Cargar catálogos' }]} />
      <PageTitle>Cargar catálogos de indicadores</PageTitle>
      <p className="mb-2 text-[var(--color-muted)]">
        Cargue el catálogo de un instrumento (FH, PAL, PEL, CDC o ADP II) desde un libro de Excel: un libro por instrumento y año. Descargue la plantilla, complete las hojas
        Plan, Cortes, Indicadores y Medios, y súbala aquí. También puede descargar el catálogo ya cargado desde el propio instrumento, editarlo y volver a subirlo.
      </p>
      <p className="mb-4 text-[var(--color-muted)]">
        Cuando un decreto cambie los indicadores, cargue un libro nuevo con el código del año o decreto nuevo. Se puede repetir: actualiza fórmulas, metas, notas y medios,
        agrega indicadores nuevos y nunca borra reportes registrados. Para los catálogos del aplicativo anterior se sigue aceptando el archivo de recursos (Recursos_Monitoreo_*.json).
      </p>
      <div className="mb-4">
        <Button type="button" variant="secondary" onClick={() => downloadFile('/api/v1/planning/monitoring/catalog-template', 'plantilla-catalogo-planificacion.xlsx')}>
          Descargar plantilla de Excel
        </Button>
      </div>
      <EtlUpload<Row>
        endpoint="/planning/monitoring/import" accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" label="Libro de catálogo (.xlsx) o recursos (.json)"
        hint="Hasta 12 MB. Primero se muestra una vista previa con lo que se creará y los hallazgos; recién después se importa."
        confirmText="Se crearán o actualizarán los instrumentos e indicadores según la vista previa. ¿Continuar?" invalidate={[['planning']]}
        summaryText={(s) => `${s.plans} instrumentos, ${s.indicators} indicadores y ${s.history} antecedentes históricos: ${s.crear} por crear, ${s.existentes} ya existentes.`}
        rowKey={(r) => r.code}
        columns={[
          { header: 'Código', cell: (r) => r.code }, { header: 'Instrumento', cell: (r) => r.title }, { header: 'Indicadores', cell: (r) => r.indicators },
          { header: 'Antecedentes', cell: (r) => r.history }, { header: 'Acción', cell: (r) => ACTION[r.action] ?? r.action },
        ]}
      />
    </>
  );
}
