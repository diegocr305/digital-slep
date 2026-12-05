import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Breadcrumb, Card, DataTable, FormField, PageTitle } from '../../components/ui';
import { api } from '../../lib/api';
import { EtlUpload } from './EtlUpload';
import { usePlanningMe } from './PlanningHome';

interface School { id: string; rbd: string; name: string; active: boolean; agreements: number; address: string | null; director: { name: string; email: string | null; phone: string | null } | null }
interface Row { rbd: string; name: string; school: string; director: string; directorAction: string }
const ACTION: Record<string, string> = { crear: 'Crear', actualizar: 'Actualizar', sin_cambios: 'Sin cambios', nuevo: 'Director nuevo', cambio: 'Cambio de director', igual: 'Mismo director', sin_director: 'Sin director' };

export function SchoolsPage() {
  const me = usePlanningMe();
  const [query, setQuery] = useState('');
  const list = useQuery({ queryKey: ['planning', 'schools', query], queryFn: () => api<School[]>(`/planning/schools?query=${encodeURIComponent(query)}`), retry: false });
  const admin = !!me.data?.admin;
  return (
    <>
      <Breadcrumb items={[{ label: 'Planificación y Control de Gestión', to: '/planificacion' }, { label: 'Establecimientos y directores' }]} />
      <PageTitle>Establecimientos y directores</PageTitle>
      {admin && (
        <EtlUpload<Row>
          endpoint="/planning/schools/import" accept=".csv,text/csv" label="Directorio de establecimientos (CSV)"
          hint="Columnas: RBD, Establecimiento, Director, RUT, Email Institucional, Celular, Dirección. Si un director cambia, el anterior queda en el historial."
          confirmText="Se crearán y actualizarán establecimientos y directores según la vista previa. ¿Continuar?" invalidate={[['planning']]}
          summaryText={(s) => `${s.schools} establecimientos: ${s.crear} por crear, ${s.actualizar} por actualizar, ${s.cambiosDeDirector} cambios de director, ${s.usuariosNuevos} personas nuevas.`}
          rowKey={(r) => r.rbd}
          columns={[
            { header: 'RBD', cell: (r) => r.rbd }, { header: 'Establecimiento', cell: (r) => r.name }, { header: 'Establecimiento: acción', cell: (r) => ACTION[r.school] ?? r.school },
            { header: 'Director/a', cell: (r) => r.director }, { header: 'Director: acción', cell: (r) => ACTION[r.directorAction] ?? r.directorAction },
          ]}
        />
      )}
      <Card title="Establecimientos cargados">
        <FormField label="Buscar por nombre o RBD" value={query} onChange={(e) => setQuery(e.target.value)} />
        {list.isError && <Alert tone="warning">No tiene acceso a este listado.</Alert>}
        {list.data && (
          <DataTable<School>
            caption="Establecimientos" rows={list.data} rowKey={(s) => s.id}
            columns={[
              { header: 'RBD', cell: (s) => s.rbd }, { header: 'Establecimiento', cell: (s) => s.name }, { header: 'Director/a', cell: (s) => s.director?.name ?? '—' },
              ...(admin ? [{ header: 'Contacto', cell: (s: School) => [s.director?.email, s.director?.phone].filter(Boolean).join(' · ') || '—' }] : []),
              { header: 'Convenios ADP', cell: (s) => s.agreements },
            ]}
          />
        )}
      </Card>
    </>
  );
}
