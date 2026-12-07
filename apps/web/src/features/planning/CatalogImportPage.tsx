import { Breadcrumb, PageTitle } from '../../components/ui';
import { EtlUpload } from './EtlUpload';

interface Row { code: string; instrument: string; title: string; indicators: number; history: number; action: string; newIndicators: number }
const ACTION: Record<string, string> = { crear: 'Crear', agregar: 'Actualizar y agregar indicadores', actualizar: 'Actualizar fichas' };

export function CatalogImportPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Cargar catálogos' }]} />
      <PageTitle>Cargar catálogos de indicadores</PageTitle>
      <p className="mb-4 text-[var(--color-muted)]">
        Carga de una vez los catálogos de FH, PAL, PEL (con sus antecedentes 2021-2026), CDC y los convenios ADP II, desde el archivo de recursos del aplicativo anterior
        (Recursos_Monitoreo_*.json; use la versión más reciente). Se puede repetir: actualiza fórmulas, metas y notas, agrega indicadores nuevos y nunca borra reportes registrados.
      </p>
      <EtlUpload<Row>
        endpoint="/planning/monitoring/import" accept=".json,application/json" label="Archivo de recursos (.json)"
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