import { useQuery } from '@tanstack/react-query';
import { MOVEMENT_TYPE_LABEL, MovementType } from '@slep/shared';
import { Link } from 'react-router-dom';
import { Breadcrumb, DataTable, StatusChip } from '../../components/ui';
import { api } from '../../lib/api';

interface Movement { id: string; type: MovementType; status: string; recipientName: string; createdAt: string; items: unknown[] }

export function MovementsPage() {
  const q = useQuery({ queryKey: ['movements'], queryFn: () => api<{ data: Movement[] }>('/movements') });
  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento', to: '/equipamiento' }, { label: 'Movimientos' }]} />
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[var(--color-ink)]">Movimientos y actas</h1>
        <Link to="/equipamiento/movimientos/nuevo" className="inline-flex min-h-[var(--target-min)] items-center rounded-[var(--radius)] bg-[var(--color-primary)] px-4 font-semibold text-white">Nuevo movimiento</Link>
      </div>
      {q.isError && <p role="alert" className="text-[var(--color-danger)]">No fue posible cargar los movimientos.</p>}
      {q.data && (
        <DataTable<Movement>
          caption="Listado de movimientos"
          rows={q.data.data}
          rowKey={(m) => m.id}
          columns={[
            { header: 'Tipo', cell: (m) => <Link className="underline" to={`/equipamiento/movimientos/${m.id}`}>{MOVEMENT_TYPE_LABEL[m.type]}</Link> },
            { header: 'Funcionario', cell: (m) => m.recipientName },
            { header: 'Ítems', cell: (m) => m.items.length },
            { header: 'Estado', cell: (m) => <StatusChip status={m.status} /> },
            { header: 'Creado', cell: (m) => new Date(m.createdAt).toLocaleDateString('es-CL') },
          ]}
        />
      )}
    </>
  );
}
