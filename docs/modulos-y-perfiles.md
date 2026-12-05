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

## Cómo se construye
- Catálogo de módulos y permisos **definido en código** (cada módulo declara sus rutas, su opción de menú y sus permisos).
- Asignación de perfiles **editable por el administrador** (matriz módulos × perfiles) y excepciones por persona.
- El menú, los accesos rápidos y la API usan el mismo catálogo: lo que no se ve tampoco se puede llamar.
- Todo cambio de perfiles queda en auditoría.
- Hoy los permisos salen de los roles; se migran sin cambiar lo que ya funciona.