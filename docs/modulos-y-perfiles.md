# Plataforma modular: módulos, perfiles y audiencias

SLEP Digital es un **ecosistema**: un núcleo común (personas, organigrama, casos, tareas, plazos, documentos, firma, auditoría) y **módulos** que cada área enciende para su uso diario o para trámites transversales.

## Tres capas
1. **Autoservicio del funcionario:** lo que hace cualquier persona del Servicio con su propia identidad: sus permisos y saldos, sus equipos, sus documentos por firmar, sus trámites.
2. **Gestión por área:** cada área administra lo suyo. Gestión de Personas: saldos, festivos, libro de asistencia y organigrama. TI: inventario y actas. Servicios Generales: conciliación.
3. **Plataforma:** usuarios, perfiles y módulos, organigrama, auditoría. Solo administración.

Una cuarta audiencia, **ciudadanía**, queda separada: trámites de cara al público con ClaveÚnica, sin acceso a nada interno.

## Módulos (catálogo)
| Módulo | Estado | Audiencia |
|---|---|---|
| Permisos y feriados | Listo | Funcionario, jefaturas, Gestión de Personas |
| Equipamiento y actas | Listo | Funcionario (sus equipos), TI |
| Inventario TI | Siguiente | TI, Servicios Generales |
| Organigrama y funcionarios | En curso | Gestión de Personas |
| Asistencia (rectificación) | Diseñado | Funcionario, jefaturas, Gestión de Personas |
| Mesa de ayuda (tickets) | Después | Funcionario y áreas |
| Trámites a la ciudadanía | Futuro | Ciudadanía |

## Perfiles
Un **perfil** es un conjunto de permisos sobre módulos. Cada permiso es módulo + acción: ver, solicitar, aprobar, administrar. El administrador arma los perfiles y los asigna a personas o a unidades, sin tocar código. Perfiles iniciales propuestos: Funcionario, Jefatura, Subdirector/Director, Gestión de Personas, TI, Servicios Generales, Auditor y Administrador.

## Cómo está construido (05-12-2026)
- **Catálogo en código** (`packages/shared/src/modules.ts`): cada módulo declara su nombre, sección, ruta, si va en los accesos rápidos, quién entra por defecto (`roles`) y si lo decide el servidor (`managed`).
- **Panel «Módulos y accesos»** (`/administracion/modulos`, administración de la plataforma y TI): apagar o encender un módulo, ordenarlo en el menú, y ampliar su audiencia a un **perfil**, a una **unidad o área** (con sus subunidades o solo ella) o a una **persona**. Cada cambio queda en la auditoría.
- **Menú y accesos rápidos** salen de `GET /api/v1/me/modules`: lo mismo que decide el servidor.
- **El servidor aplica la misma regla** en los módulos `managed` con `@RequireModule('codigo')`: activos, equipos por recuperar, cargar inventario, Gestión de Personas, cargar organigrama, auditoría y mesa de ayuda. Un módulo apagado responde 403 aunque se llame al API directamente.
- **Módulos heredados** (`managed: false`: permisos, movimientos, devoluciones, usuarios, inicio) siguen con los perfiles fijos de cada endpoint. El panel los puede apagar o reordenar, pero no ampliar su audiencia. Se migran de a uno.
- **Presupuesto (CDP)**: «Solicitudes de CDP» lo ve cualquier funcionario (pedir, visar, firmar). «Bandeja de Presupuesto» y «Administrar Presupuesto» son solo del perfil de plataforma **Presupuesto** (PRESUPUESTO), que asigna la administración o TI en Usuarios. Los firmantes del certificado y los catálogos (PAC, imputaciones, leyes) se administran dentro del módulo. Ver docs/presupuesto-cdp.md.
- **Jurídica**: los submódulos (`juridica_sumarios`, `juridica_recursos`, `juridica_judicial`) y `juridica_admin` son de `JURIDICA_ADMIN` y de la administración de la plataforma. El equipo con el perfil `JURIDICA` ve solo los que se le habilitan por persona (acceso por persona del catálogo). Quien se designa en un expediente recibe el submódulo mientras tenga una calidad vigente. Ver `docs/juridica.md`.
- **Personal de establecimientos** (perfil `ESTABLECIMIENTO`): quien tiene este perfil y ningún otro solo abre los módulos marcados `schools: true` en el catálogo (Inicio, Mesa de ayuda y Mi establecimiento). La regla está en `canOpenModule` y el servidor la refuerza en `AuthGuard` con una lista de rutas permitidas (`SCHOOL_ALLOWED_PATHS`): todo lo demás responde 403, aunque el endpoint no pida un perfil. Un perfil de establecimiento no se mezcla con otros: quien ya es funcionario/a no se convierte.
- **Planificación** gestiona su propio acceso por instrumento (`InstrumentGrant`) dentro del módulo. La administración del módulo se da con el perfil de plataforma **Planificación y Control de Gestión** (`PLANIFICACION_CONTROL`), que asigna la administración o TI en Usuarios. Quien lo tiene ve todos los instrumentos, hace las cargas, corrige datos, revisa reportes y asigna los accesos por instrumento a los demás.
- **Los módulos restringidos** (Inicio, Módulos y accesos, Usuarios) no se pueden apagar y solo la administración de la plataforma cambia su configuración.

## Delegación a TI
TI (`ADMIN_TI`) usa el panel de módulos y la pantalla de Usuarios sin depender de la administración de la plataforma, con estos límites del servidor:
- No asigna ni quita el perfil de administrador de la plataforma, ni modifica a quien lo tiene.
- No cambia sus propios perfiles.
- No hace cargas masivas de usuarios.
- No cambia los módulos restringidos.

## Pendiente
- Migrar los módulos heredados a `@RequireModule` para poder ampliar su audiencia.
- Perfiles como paquetes con nombre propio (hoy se amplía por perfil existente, unidad o persona).
- Acciones por módulo (ver, solicitar, aprobar, administrar): hoy el acceso es al módulo y las acciones sensibles siguen por perfil.