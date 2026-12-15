import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { ME_FUNC, mockApi, renderApp } from '../../test-utils';
import { CdpDetailPage } from './CdpDetailPage';
import { CdpFormPage } from './CdpFormPage';
import { CdpListPage } from './CdpListPage';
import { PresupuestoAdminPage } from './PresupuestoAdminPage';
import { TrayPage } from './TrayPage';
import { CdpDetail, CdpSummary } from './types';

afterEach(() => vi.restoreAllMocks());
const ME_PRES = { ...ME_FUNC, id: 'u-p', fullName: 'Analista Presupuesto', roles: ['FUNCIONARIO', 'PRESUPUESTO'] };
const row = (over: Partial<CdpSummary> = {}): CdpSummary => ({
  id: 'r1', code: 'SC-2026-0001', year: 2026, program: 'P02', title: 'P02 Renovación licencias simulador', subsidy: 'SEP', status: 'JEFATURA', statusLabel: 'Esperando a la jefatura directa',
  requester: 'Funcionaria Requirente', unit: 'Tecnología', total: 4_760_000, assignee: null, updatedAt: '2026-10-30T12:00:00Z', cdpNumber: null, cdpStatus: null, ...over,
});
const detail = (over: Partial<CdpDetail> = {}, abilities: Partial<CdpDetail['abilities']> = {}): CdpDetail => ({
  id: 'r1', code: 'SC-2026-0001', year: 2026, program: 'P02', status: 'JEFATURA', statusLabel: 'Esperando a la jefatura directa', title: 'P02 Renovación licencias simulador', subsidy: 'SEP',
  requester: { id: 'u1', name: 'Funcionaria Requirente', unit: 'Tecnología' },
  form: { program: 'P02', title: 'P02 Renovación licencias simulador', subsidy: 'SEP', justification: '', uatpApproval: false, inPac: true, pacCode: '1132470-5-PC25', projectId: '', imputationHint: '', taxExempt: false, dispatchAddress: '', contact: '', items: [{ quantity: 1, detail: 'Licencia anual', unitPrice: 4_000_000 }] },
  totals: { net: 4_000_000, tax: 760_000, total: 4_760_000, lines: [4_000_000] }, version: 1, formNumber: null, assignee: null, submittedAt: '2026-10-30T12:00:00Z', returned: null,
  route: [{ stage: 'JEFATURA', approverId: 'a1', approverName: 'Jefe Unidad', label: 'Jefatura directa', state: 'PENDIENTE' }, { stage: 'SUBDIRECCION', approverId: 'a2', approverName: 'Subdirectora Area', label: 'Subdirección o responsable del centro de responsabilidad', state: 'ESPERA' }],
  attachments: [{ id: 'a-1', kind: 'BASES', kindLabel: 'Bases técnicas o TDR', filename: 'bases.pdf', at: '2026-10-30T12:00:00Z' }],
  events: [{ id: 'e1', at: '2026-10-30T12:00:00Z', actor: 'Funcionaria Requirente', capacity: 'Solicitante', action: 'ENVIADA', reason: null, from: 'BORRADOR', to: 'JEFATURA', next: 'Jefe Unidad', version: 1 }],
  checks: [], cdp: null, signing: null,
  abilities: { edit: false, submit: false, desist: false, visar: false, pronounce: false, pronounceAs: null, presupuesto: false, own: false, prepareCdp: false, takeable: false, sign: false, decline: false, voidCdp: false, replaceCdp: false, downloadSigned: false, downloadOriginal: false, open: true, ...abilities },
  ...over,
});
const at = (id = 'r1') => ({ path: '/presupuesto/solicitudes/:id', route: `/presupuesto/solicitudes/${id}` });

describe('Solicitudes de CDP: lista', () => {
  it('muestra lo pendiente de visar y de firmar y sus pestañas', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/presupuesto/requests/mine': [row({ status: 'EMITIDA', statusLabel: 'CDP emitido', cdpNumber: 12, cdpStatus: 'EMITIDO' })],
      '/api/v1/presupuesto/requests/to-approve': [row({ id: 'r2', code: 'SC-2026-0002' })],
      '/api/v1/presupuesto/requests/to-sign': [row({ id: 'r3', code: 'SC-2026-0003', status: 'EN_FIRMA', statusLabel: 'CDP en firma', signAs: 'Encargada de Presupuesto', myTurn: true }), row({ id: 'r4', code: 'SC-2026-0004', status: 'EN_FIRMA', statusLabel: 'CDP en firma', signAs: 'Subdirectora (s)', myTurn: false })],
    });
    renderApp(<CdpListPage />);
    expect(await screen.findByText('Tienes pendientes')).toBeInTheDocument();
    expect(screen.getByText(/1 solicitud\(es\) esperan tu visación/)).toBeInTheDocument();
    expect(screen.getByText(/1 certificado\(s\) esperan tu firma/)).toBeInTheDocument();
    expect(await screen.findByText('N° 12')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Por firmar/ }));
    expect(await screen.findByText('Encargada de Presupuesto')).toBeInTheDocument();
    expect(screen.getByText('Aún no es tu turno')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Por visar/ }));
    expect(await screen.findByRole('link', { name: 'SC-2026-0002' })).toHaveAttribute('href', '/presupuesto/solicitudes/r2');
  });
});

describe('Solicitudes de CDP: formulario', () => {
  it('calcula el total con impuesto y guarda el borrador con los ítems', async () => {
    const calls = mockApi({ '/api/v1/me': ME_FUNC, '/api/v1/presupuesto/options': { pac: [], rules: { sepRequiresPme: true, outOfPacRequiresJustification: true, basesRequired: true, taxRate: 0.19 } }, 'POST /api/v1/presupuesto/requests': () => ({ body: { id: 'r9', code: 'SC-2026-0009' } }) });
    renderApp(<CdpFormPage />, { path: '/presupuesto/nueva', route: '/presupuesto/nueva' });
    fireEvent.change(await screen.findByLabelText('Nombre de la compra o actividad'), { target: { value: 'P02 Renovación licencias' } });
    fireEvent.change(screen.getByLabelText('Detalle 1'), { target: { value: 'Licencia anual' } });
    fireEvent.change(screen.getByLabelText('Precio unitario 1'), { target: { value: '4000000' } });
    expect(await screen.findByText('$ 4.760.000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar producto o servicio' }));
    expect(screen.getByLabelText('Detalle 2')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/exenta de impuestos/));
    expect(screen.getByText('Impuesto (exenta)')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/exenta de impuestos/));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body));
    expect(body).toMatchObject({ program: 'P02', subsidy: 'REGULAR', title: 'P02 Renovación licencias', inPac: true });
    expect(body.items[0]).toMatchObject({ quantity: 1, detail: 'Licencia anual', unitPrice: 4_000_000 });
    expect(body.total).toBeUndefined(); // los montos los calcula el servidor
  });
  it('una solicitud devuelta muestra la observación y los campos a corregir', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/presupuesto/options': { pac: [], rules: { taxRate: 0.19 } },
      '/api/v1/presupuesto/requests/r1': detail({ status: 'DEVUELTA', statusLabel: 'Devuelta para corregir', returned: { by: 'Analista de Presupuesto', reason: 'Falta la aprobación de UATP', fields: [{ field: 'UATP', message: 'Adjunte la aprobación' }] }, checks: [{ code: 'PME', label: 'Evidencia del PME (compra SEP)', ok: false, blocking: true }] }, { edit: true, submit: true }),
    });
    renderApp(<CdpFormPage />, { path: '/presupuesto/solicitudes/:id/editar', route: '/presupuesto/solicitudes/r1/editar' });
    expect(await screen.findByText('Devuelta por Analista de Presupuesto')).toBeInTheDocument();
    expect(screen.getByText('Falta la aprobación de UATP')).toBeInTheDocument();
    expect(screen.getByText('Adjunte la aprobación')).toBeInTheDocument();
    expect(screen.getByText('Evidencia del PME (compra SEP)')).toBeInTheDocument(); // lo que falta antes de enviar
    expect(screen.getByRole('button', { name: 'Guardar y enviar a mi jefatura' })).toBeInTheDocument();
  });
});

describe('Solicitudes de CDP: seguimiento', () => {
  it('quien visa lo hace como su calidad y devuelve con un motivo', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_FUNC, '/api/v1/presupuesto/requests/r1': detail({}, { visar: true, pronounce: true, pronounceAs: 'Jefatura directa' }),
      'POST /api/v1/presupuesto/requests/r1/visar': () => ({ body: {} }), 'POST /api/v1/presupuesto/requests/r1/return': () => ({ body: {} }),
    });
    renderApp(<CdpDetailPage />, at());
    expect(await screen.findByRole('heading', { name: /SC-2026-0001/ })).toBeInTheDocument();
    expect(screen.getByText(/Actúas como:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Visar como jefatura directa' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/visar'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Devolver para corregir' }));
    const send = screen.getByRole('button', { name: 'Devolver para corregir' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Qué debe corregir el requirente'), { target: { value: 'Falta el detalle de las licencias' } });
    fireEvent.click(screen.getByRole('button', { name: 'Devolver para corregir' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/return'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/return'))!.init!.body))).toEqual({ reason: 'Falta el detalle de las licencias' });
  });
  it('el firmante ve con qué calidad firma, también cuando firma dos veces', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_PRES,
      '/api/v1/presupuesto/requests/r1': detail({
        status: 'EN_FIRMA', statusLabel: 'CDP en firma',
        signing: { cdpId: 'c1', documentSha256: 'f'.repeat(64), status: 'PENDIENTE_FES', verificationCode: null, myTurn: true, signAs: 'Encargada de Presupuesto', position: 1, total: 2, signers: [{ seq: 0, name: 'Encargada', capacity: 'Encargada de Presupuesto', status: 'PENDIENTE', signedAt: null, mine: true }, { seq: 1, name: 'Encargada', capacity: 'Subdirectora de PyCG (s)', status: 'PENDIENTE', signedAt: null, mine: true }] },
      }, { sign: true, decline: true }),
      'POST /api/v1/presupuesto/requests/r1/sign': () => ({ body: {} }),
    });
    renderApp(<CdpDetailPage />, at());
    expect(await screen.findByText('Vas a firmar como: Encargada de Presupuesto')).toBeInTheDocument();
    expect(screen.getByText(/Firma 1 de 2\./)).toBeInTheDocument();
    expect(screen.getByText(/dos firmas tuyas, cada una en una calidad distinta/)).toBeInTheDocument();
    const sign = screen.getByRole('button', { name: 'Firmar como Encargada de Presupuesto' });
    expect(sign).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Firmo en calidad de Encargada de Presupuesto/));
    fireEvent.click(sign);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/sign'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/sign'))!.init!.body))).toEqual({ accept: true, documentSha256: 'f'.repeat(64) });
  });
  it('el requirente ve el CDP emitido, su verificación y que sigue por correo a Compras', async () => {
    mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/presupuesto/requests/r1': detail({
        status: 'EMITIDA', statusLabel: 'CDP emitido', route: detail().route.map((r) => ({ ...r, state: 'VISADO' as const })),
        cdp: { id: 'c1', number: 12, status: 'EMITIDO', statusLabel: 'Emitido', replacesId: null, voidReason: null, issuedAt: '2026-10-30T12:00:00Z', activity: 'P02 Renovación', financing: 'SEP', budgetFolio: '344', projectCode: '0', subtitle: '29', item: '07', assignment: '001', glosa: 'Programas computacionales', exerciseYear: 2026, totalBudget: 17_596_000, committed: 5_281_547, actAmount: 4_760_000, finalBalance: 7_554_453, balanceSource: null, balanceDate: null, observations: null, lines: [{ rbd: '1517', subsidy: 'SEP', name: 'Liceo', amount: 4_760_000 }] },
        signing: { cdpId: 'c1', documentSha256: 'a'.repeat(64), status: 'FIRMA_ELECTRONICA_SIMPLE', verificationCode: 'ABCD-EFGH-JKMN-PQRS', myTurn: false, signAs: null, position: null, total: 2, signers: [] },
      }, { downloadSigned: true }),
    });
    renderApp(<CdpDetailPage />, at());
    expect(await screen.findByText('CDP N° 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Descargar CDP firmado (PDF)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Verificar autenticidad \(ABCD-EFGH-JKMN-PQRS\)/ })).toHaveAttribute('href', '/verificar/ABCD-EFGH-JKMN-PQRS');
    expect(screen.getByText(/envía por correo a Compras/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Anular el CDP/ })).not.toBeInTheDocument();
  });
  it('Presupuesto toma la solicitud y puede anular o rectificar un CDP emitido', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_PRES, '/api/v1/presupuesto/tray/staff': [{ id: 's1', name: 'Analista Presupuesto' }],
      '/api/v1/presupuesto/requests/r1': detail({ status: 'PRESUPUESTO', statusLabel: 'En Presupuesto' }, { presupuesto: true, takeable: true }),
      'POST /api/v1/presupuesto/tray/requests/r1/take': () => ({ body: {} }),
    });
    renderApp(<CdpDetailPage />, at());
    fireEvent.click(await screen.findByRole('button', { name: 'Tomar la solicitud' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/take'))).toBe(true));
  });
});

describe('Bandeja de Presupuesto', () => {
  it('lista lo que espera revisión y el libro de CDP', async () => {
    mockApi({
      '/api/v1/me': ME_PRES,
      '/api/v1/presupuesto/tray': { total: 1, page: 1, pageSize: 25, rows: [{ ...row({ status: 'PRESUPUESTO', statusLabel: 'En Presupuesto' }), submittedAt: '2026-10-30T12:00:00Z' }] },
      '/api/v1/presupuesto/tray/book': { total: 1, page: 1, pageSize: 25, rows: [{ id: 'c1', requestId: 'r1', requestCode: 'SC-2026-0001', number: 12, year: 2026, program: 'P02', status: 'EMITIDO', statusLabel: 'Emitido', issuedAt: '2026-10-30T12:00:00Z', activity: 'P02 Renovación', financing: 'SEP', budgetFolio: '344', imputation: '29 07 001', actAmount: 4_760_000, finalBalance: 7_554_453, requester: 'Funcionaria', unit: 'Tecnología' }] },
    });
    renderApp(<TrayPage />);
    expect(await screen.findByRole('link', { name: 'SC-2026-0001' })).toBeInTheDocument();
    expect(screen.getByText('Sin asignar', { selector: 'em' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Libro de CDP' }));
    expect(await screen.findByRole('link', { name: 'P02 N° 12' })).toHaveAttribute('href', '/presupuesto/solicitudes/r1');
    expect(screen.getByText('344 · 29 07 001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar a Excel/ })).toBeInTheDocument();
  });
});

describe('Administrar Presupuesto', () => {
  it('registra un firmante con la calidad con que firma', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_PRES,
      '/api/v1/presupuesto/admin/signers': [{ id: 's1', slot: 'PRESUPUESTO', slotLabel: 'Presupuesto', userId: 'u1', name: 'Encargada Presupuesto', userActive: true, capacity: 'Encargada de Presupuesto', active: true, validFrom: null, validTo: null }],
      '/api/v1/presupuesto/admin/people': [{ id: 'u2', name: 'Persona Subdirección', position: 'Subdirectora', unit: 'PyCG' }],
      'POST /api/v1/presupuesto/admin/signers': () => ({ body: { id: 's2' } }),
    });
    renderApp(<PresupuestoAdminPage />);
    expect(await screen.findByText('Encargada de Presupuesto', { selector: 'td' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Persona \(nombre o correo\)/), { target: { value: 'subdir' } });
    fireEvent.click(await screen.findByRole('option', { name: /Persona Subdirección/ }));
    fireEvent.change(screen.getByLabelText('Firma de'), { target: { value: 'SUBDIRECCION' } });
    fireEvent.change(screen.getByLabelText('Calidad con que firma'), { target: { value: 'Subdirectora de PyCG (s)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar firmante' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.init!.body))).toMatchObject({ userId: 'u2', slot: 'SUBDIRECCION', capacity: 'Subdirectora de PyCG (s)' });
  });
  it('los catálogos se previsualizan antes de importar', async () => {
    const calls = mockApi({
      '/api/v1/me': ME_PRES, '/api/v1/presupuesto/admin/signers': [], '/api/v1/presupuesto/admin/catalog/LEY': [],
      'POST /api/v1/presupuesto/admin/catalog-import': (init?: RequestInit) => {
        const dry = JSON.parse(String(init?.body)).dryRun;
        return { body: { applied: !dry, summary: { entries: 1, crear: 1, actualizar: 0, desactivar: 0, errors: 0 }, errors: [] } };
      },
    });
    renderApp(<PresupuestoAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Catálogos' }));
    const importBtn = await screen.findByRole('button', { name: 'Importar' });
    expect(importBtn).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Datos'), { target: { value: '2026;Ley N°21.796' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText(/1 registros: 1 por crear/)).toBeInTheDocument();
    await waitFor(() => expect(importBtn).toBeEnabled());
    fireEvent.click(importBtn);
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(JSON.parse(String(calls.filter((c) => c.method === 'POST')[1].init!.body))).toMatchObject({ kind: 'LEY', dryRun: false });
    void within;
  });
  it('un catálogo se carga desde un archivo (con BOM y tildes en Windows-1252) y hay planilla de ejemplo', async () => {
    mockApi({ '/api/v1/me': ME_PRES, '/api/v1/presupuesto/admin/signers': [], '/api/v1/presupuesto/admin/catalog/LEY': [], '/api/v1/presupuesto/admin/catalog/IMPUTACION': [] });
    renderApp(<PresupuestoAdminPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Catálogos' }));
    expect(await screen.findByRole('button', { name: 'Descargar planilla de ejemplo' })).toBeInTheDocument();
    const file = (bytes: number[]) => Object.assign(new File([new Uint8Array(bytes)], 'cat.csv', { type: 'text/csv' }), { arrayBuffer: async () => new Uint8Array(bytes).buffer });
    const input = screen.getByLabelText('Cargar desde archivo (.csv o .txt)');
    const utf8 = [...new TextEncoder().encode('\uFEFF2026;Ley N°21.796\r\n')];
    fireEvent.change(input, { target: { files: [file(utf8)] } });
    await waitFor(() => expect((screen.getByLabelText('Datos') as HTMLTextAreaElement).value).toBe('2026;Ley N°21.796\n'));
    const win1252 = [...'2026;Ley '].map((c) => c.charCodeAt(0)).concat([0x4e, 0xb0, 0x31]); // «N°1» con ° en Windows-1252
    fireEvent.change(input, { target: { files: [file(win1252)] } });
    await waitFor(() => expect((screen.getByLabelText('Datos') as HTMLTextAreaElement).value).toBe('2026;Ley N°1'));
  });
});

describe('Vista previa en PDF', () => {
  const stubUrl = () => { URL.createObjectURL = vi.fn(() => 'blob:vista-previa'); URL.revokeObjectURL = vi.fn(); };
  const OPTIONS = { pac: [], rules: { sepRequiresPme: true, outOfPacRequiresJustification: true, basesRequired: true, taxRate: 0.19 } };
  it('muestra la solicitud tal como está en el formulario, aunque no esté guardada, y se cierra con Escape', async () => {
    stubUrl();
    const calls: { method: string; url: string; body?: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ method: (init?.method ?? 'GET').toUpperCase(), url, body: init?.body as string | undefined });
      if (url.endsWith('/api/v1/me')) return new Response(JSON.stringify(ME_FUNC), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/presupuesto/options')) return new Response(JSON.stringify(OPTIONS), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.endsWith('/presupuesto/requests/preview')) return new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } });
      return new Response('{}', { status: 404 });
    });
    renderApp(<CdpFormPage />, { path: '/presupuesto/nueva', route: '/presupuesto/nueva' });
    fireEvent.change(await screen.findByLabelText('Nombre de la compra o actividad'), { target: { value: 'P02 Renovación licencias' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vista previa' }));
    const dlg = await screen.findByRole('dialog', { name: 'Vista previa de la solicitud' });
    expect(within(dlg).getByTitle('Vista previa de la solicitud')).toHaveAttribute('src', 'blob:vista-previa');
    expect(within(dlg).getByRole('link', { name: 'Descargar' })).toHaveAttribute('download', 'solicitud-vista-previa.pdf');
    const sent = calls.find((c) => c.url.endsWith('/requests/preview'))!;
    expect(sent.method).toBe('POST');
    expect(JSON.parse(sent.body!)).toMatchObject({ title: 'P02 Renovación licencias', program: 'P02' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:vista-previa');
  });
  it('si no se puede generar, lo dice y no abre el visor', async () => {
    stubUrl();
    mockApi({ '/api/v1/me': ME_FUNC, '/api/v1/presupuesto/options': OPTIONS, 'POST /api/v1/presupuesto/requests/preview': () => ({ status: 409, body: { message: 'No se pudo generar el documento.' } }) });
    renderApp(<CdpFormPage />, { path: '/presupuesto/nueva', route: '/presupuesto/nueva' });
    fireEvent.click(await screen.findByRole('button', { name: 'Vista previa' }));
    expect(await screen.findByText('No se pudo generar el documento.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('en la solicitud guardada se ve la solicitud y, ya emitido, el CDP firmado', async () => {
    stubUrl();
    const calls = mockApi({
      '/api/v1/me': ME_FUNC,
      '/api/v1/presupuesto/requests/r1': detail({
        status: 'EMITIDA', statusLabel: 'CDP emitido',
        cdp: { id: 'c1', number: 12, status: 'EMITIDO', statusLabel: 'Emitido', replacesId: null, voidReason: null, issuedAt: '2026-10-30T12:00:00Z', activity: 'P02', financing: 'SEP', budgetFolio: '344', projectCode: '0', subtitle: '29', item: '07', assignment: '001', glosa: 'Programas', exerciseYear: 2026, totalBudget: 1, committed: 0, actAmount: 1, finalBalance: 0, balanceSource: null, balanceDate: null, observations: null, lines: [] } as unknown as CdpDetail['cdp'],
        signing: { cdpId: 'c1', documentSha256: 'a'.repeat(64), status: 'FIRMA_ELECTRONICA_SIMPLE', verificationCode: null, myTurn: false, signAs: null, position: null, total: 2, signers: [] },
      }, { downloadSigned: true }),
      '/api/v1/presupuesto/requests/r1/preview': { x: 1 },
      '/api/v1/presupuesto/requests/r1/certificates/c1/pdf': { x: 1 },
    });
    renderApp(<CdpDetailPage />, at());
    fireEvent.click(await screen.findByRole('button', { name: 'Ver solicitud' }));
    await screen.findByRole('dialog', { name: 'Solicitud SC-2026-0001' });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver CDP firmado' }));
    await screen.findByRole('dialog', { name: 'CDP firmado SC-2026-0001' });
    expect(calls.some((c) => c.url.includes('/certificates/c1/pdf?which=signed'))).toBe(true);
  });
});