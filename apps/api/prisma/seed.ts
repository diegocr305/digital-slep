/* Datos FICTICIOS para desarrollo. No usar con datos reales. */
import { PrismaClient } from '@prisma/client';
import { computeRunDv } from '@slep/shared';

const prisma = new PrismaClient();
const run = (n: number) => `${n}-${computeRunDv(n)}`;

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Seed de demostración prohibido en producción');

  const unitName = 'Subdirección de Planificación y Control de Gestión';
  const planificacion =
    (await prisma.orgUnit.findFirst({ where: { name: unitName, parentId: null } })) ??
    (await prisma.orgUnit.create({ data: { name: unitName, kind: 'SUBDIRECCION' } }));

  const people = [
    { n: 10000001, name: 'Ana Ficticia Admin', roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI'], pos: 'Encargada de Tecnología e Informática' },
    { n: 10000002, name: 'Bruno Ficticio Operador', roles: ['OPERADOR_TI'], pos: 'Soporte TI' },
    { n: 10000003, name: 'Carla Ficticia Funcionaria', roles: ['FUNCIONARIO'], pos: 'Analista' },
    { n: 10000004, name: 'Diego Ficticio Auditor', roles: ['AUDITOR'], pos: 'Auditor' },
    // RUN de prueba de ClaveÚnica sandbox/QA (Manual de Integración, paso 2). 88.888.888-8 y 99.999.999-9
    // quedan SIN registrar a propósito para demostrar el rechazo con cierre de sesión implícito.
    { n: 44444444, name: 'Usuario Prueba ClaveÚnica Admin', roles: ['ADMIN_PLATAFORMA', 'ADMIN_TI'], pos: 'Prueba sandbox' },
    { n: 55555555, name: 'Usuario Prueba ClaveÚnica Funcionario', roles: ['FUNCIONARIO'], pos: 'Prueba sandbox' },
  ];
  for (const p of people) {
    const u = await prisma.user.upsert({
      where: { run: run(p.n) }, update: {},
      create: { run: run(p.n), fullName: p.name, email: `${p.name.split(' ')[0].toLowerCase()}@ejemplo.invalid`, position: p.pos, source: 'seed' },
    });
    await prisma.orgMembership.upsert({ where: { userId_orgUnitId: { userId: u.id, orgUnitId: planificacion.id } }, update: {}, create: { userId: u.id, orgUnitId: planificacion.id } });
    for (const r of p.roles) {
      const exists = await prisma.userRole.findFirst({ where: { userId: u.id, role: r, orgUnitId: null } });
      if (!exists) await prisma.userRole.create({ data: { userId: u.id, role: r } });
    }
  }

  const assets = [
    { category: 'NOTEBOOK', brand: 'Lenovo', model: 'ThinkPad E14', serial: 'DEMO-NB-001', inventoryNumber: 'DEMO-INV-0001' },
    { category: 'NOTEBOOK', brand: 'Dell', model: 'Latitude 5440', serial: 'DEMO-NB-002', inventoryNumber: 'DEMO-INV-0002' },
    { category: 'MONITOR', brand: 'HP', model: 'P24h', serial: 'DEMO-MO-001' },
    { category: 'CARGADOR', brand: 'Lenovo', model: '65W USB-C', serial: 'DEMO-CH-001', isAccessory: true },
  ];
  for (const a of assets) {
    const exists = await prisma.asset.findFirst({ where: { serial: a.serial } });
    if (!exists) await prisma.asset.create({ data: { physicalStatus: 'N', ...a } });
  }
  console.log('Seed ficticio listo. RUN admin:', run(10000001));
}

main().finally(() => prisma.$disconnect());
