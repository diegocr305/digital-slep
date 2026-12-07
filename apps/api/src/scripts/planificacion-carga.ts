/**
 * Carga masiva de Planificación y Control de Gestión, desde una carpeta del servidor, con las mismas reglas que las pantallas de carga.
 * Por defecto solo muestra la vista previa; con --aplicar guarda. Cada carga es idempotente: se puede repetir.
 *
 *   node dist/scripts/planificacion-carga.js <carpeta> <RUN de quien carga> [--aplicar]
 *
 * Archivos que busca en la carpeta (por nombre):
 *   *Directorio*.csv                 -> establecimientos y directores
 *   *Base_Convenios_ADP_EE*.xlsx     -> convenios ADP de directores (requiere el directorio)
 *   *Recursos_Monitoreo_*.json       -> catálogos FH, PAL, PEL (con antecedentes 2021-2026), CDC y ADP II (usa el más reciente)
 * La persona indicada debe ser administradora de la plataforma o de Planificación; queda como autora en la auditoría.
 */
import '../load-env-file';
import { NestFactory } from '@nestjs/core';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { isValidRun, normalizeRun } from '@slep/shared';
import { AppModule } from '../app.module';
import { AuthUser } from '../auth/auth';
import { decodeBook } from '../attendance/libro-asistencia';
import { PrismaService } from '../prisma/prisma.service';
import { AdpEeService } from '../planning/adp-ee.module';
import { MonitoringService } from '../planning/monitoring.module';
import { SchoolsService } from '../planning/schools.module';
import { RoleName } from '@slep/shared';

type Result = { summary: Record<string, unknown>; findings: { severity: string; code: string; message: string }[] };
function report(title: string, r: Result) {
  console.log(`\n== ${title}`);
  console.log(`   ${JSON.stringify(r.summary)}`);
  const by = new Map<string, { n: number; s: string; m: string }>();
  for (const f of r.findings) { const k = `${f.severity}:${f.code}`; const e = by.get(k) ?? { n: 0, s: f.severity, m: f.message }; e.n++; by.set(k, e); }
  for (const [k, e] of by) console.log(`   [${e.s.toUpperCase()}] ${k.split(':')[1]} x${e.n}: ${e.m.slice(0, 180)}`);
}

async function main() {
  const [dir, runArg, ...rest] = process.argv.slice(2);
  const apply = rest.includes('--aplicar');
  if (!dir || !runArg || !isValidRun(runArg)) { console.error('Uso: planificacion-carga.js <carpeta> <RUN> [--aplicar]'); process.exit(2); }
  const files = readdirSync(dir).map((f) => path.join(dir, f)).filter((f) => statSync(f).isFile());
  const pick = (re: RegExp) => files.filter((f) => re.test(path.basename(f))).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  const directorio = pick(/directorio.*\.csv$/i);
  const adp = pick(/base_convenios_adp_ee.*\.xlsx$/i);
  const catalog = files.filter((f) => /recursos_monitoreo_.*\.json$/i.test(path.basename(f)))
    // El más reciente por versión (v16 > v15 ...) o por fecha.
    .sort((a, b) => (Number(/_v(\d+)/i.exec(b)?.[1] ?? 0) - Number(/_v(\d+)/i.exec(a)?.[1] ?? 0)) || statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  console.log(`Carpeta: ${dir}\n  directorio: ${directorio ? path.basename(directorio) : '(no encontrado)'}\n  convenios ADP EE: ${adp ? path.basename(adp) : '(no encontrado)'}\n  catálogos: ${catalog ? path.basename(catalog) : '(no encontrado)'}`);
  console.log(apply ? '\nModo: APLICAR (se guardan los cambios)' : '\nModo: vista previa (no se guarda nada; agregue --aplicar para guardar)');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const prisma = app.get(PrismaService);
    const u = await prisma.user.findUnique({ where: { run: normalizeRun(runArg) }, include: { roles: true } });
    if (!u || !u.active) throw new Error('La persona indicada no existe o está inactiva');
    const actor: AuthUser = { id: u.id, run: u.run, fullName: u.fullName, roles: u.roles.map((r) => r.role as RoleName), authMethod: 'claveunica' };
    let failed = false;
    const step = async (title: string, f: () => Promise<Result>) => {
      try { report(title, await f()); } catch (e) {
        failed = true;
        const body = (e as { response?: Result & { message?: string } }).response;
        if (body?.summary) report(`${title} (NO APLICADO: hay errores)`, body);
        else console.log(`\n== ${title}\n   ERROR: ${(e as Error).message}`);
      }
    };
    if (directorio) await step('Establecimientos y directores', () => app.get(SchoolsService).importDirectorio(decodeBook(readFileSync(directorio)), actor, !apply) as Promise<Result>);
    if (adp) await step('Convenios ADP EE', () => app.get(AdpEeService).importAgreements(readFileSync(adp), actor, !apply) as Promise<Result>);
    if (catalog) await step('Catálogos FH, PAL, PEL, CDC y ADP II', () => app.get(MonitoringService).importCatalog(readFileSync(catalog), actor, !apply) as Promise<Result>);
    if (!apply && directorio && adp) console.log('\nNota: en la vista previa, «ESTABLECIMIENTO_NUEVO» de los convenios es esperable: el directorio aún no se guardó. Con --aplicar se carga primero.');
    console.log(failed ? '\nTerminó con errores: revise los mensajes.' : apply ? '\nCarga aplicada.' : '\nVista previa lista. Para guardar, repita con --aplicar.');
    process.exitCode = failed ? 1 : 0;
  } finally {
    await app.close();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
