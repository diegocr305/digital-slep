import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Breadcrumb, DataTable, FormField, StatusChip } from '../../components/ui';
import { api } from '../../lib/api';

interface Asset {
  id: string; category: string; brand?: string; model?: string; serial?: string; inventoryNumber?: string;
  operationalStatus: string; reconciliation: string; assignments: { user: { fullName: string } }[];
}

export function AssetsPage() {
  const [params] = useSearchParams();
  const status = params.get('status') ?? '';
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['assets', query, status, page], queryFn: () => api<{ total: number; pageSize: number; data: Asset[] }>(`/assets?query=${encodeURIComponent(query)}&status=${status}&page=${page}`) });

  return (
    <>
      <Breadcrumb items={[{ label: 'Equipamiento', to: '/equipamiento' }, { label: 'Activos' }]} />
      <h1 className="mb-4 text-2xl font-bold text-[var(--color-ink)]">Activos tecnológicos</h1>
      <FormField label="Buscar por serie, inventario, marca, modelo o funcionario" type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
      {q.isError && <p role="alert" className="text-[var(--color-danger)]">No fue posible cargar los activos.</p>}
      {q.data && (
        <>
          <DataTable<Asset>
            caption="Listado de activos"
            rows={q.data.data}
            rowKey={(a) => a.id}
            columns={[
              { header: 'Equipo', cell: (a) => `${a.category} ${a.brand ?? ''} ${a.model ?? ''}` },
              { header: 'Serie', cell: (a) => a.serial ?? '—' },
              { header: 'Inventario', cell: (a) => a.inventoryNumber ?? '—' },
              { header: 'Estado', cell: (a) => <StatusChip status={a.operationalStatus} /> },
              { header: 'Custodio', cell: (a) => a.assignments[0]?.user.fullName ?? '—' },
              { header: 'Conciliación', cell: (a) => a.reconciliation.replaceAll('_', ' ') },
            ]}
          />
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            {q.data.total} resultados · página {page}{' '}
            <button className="underline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>{' · '}
            <button className="underline" disabled={page * q.data.pageSize >= q.data.total} onClick={() => setPage(page + 1)}>Siguiente</button>
          </p>
        </>
      )}
    </>
  );
}
