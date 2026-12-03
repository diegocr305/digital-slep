# ADR 0001: Monolito modular con núcleo común para todas las áreas

- Estado: aceptada
- Fecha: 2 de diciembre de 2026

## Contexto

SLEP Digital comenzará con TI (equipamiento tecnológico) y seguirá con Jurídica (expedientes sumariales), Planificación y Control de Gestión (CDC, PMG, convenios ADP) y Presupuesto (solicitud de CDP). Todas las áreas necesitan expedientes con documentos versionados, firma electrónica, plazos con alertas, tareas asignables a personas o equipos, permisos por unidad y auditoría.

## Decisión

Un monolito modular (React + NestJS + PostgreSQL) con un **núcleo común** y un módulo por área.

Núcleo (tablas `Case`, `CaseTask`, `Team`, `Deadline`, `DeadlineAlert`, `Document`, `SignatureRequest`, `AuditEvent`, `User`, `OrgUnit`, `UserRole`):
- `Case`: expediente genérico con `module`, `kind`, `status` y marca `confidential`.
- `CaseTask`: tarea asignada a una persona (`assigneeId`) o a un equipo, comité o grupo de trabajo (`teamId`).
- `Deadline` y `DeadlineAlert`: plazos con alertas por días de anticipación, idempotentes.
- `Document` y firma: versiones inmutables, hash SHA-256, original y firmado separados.
- `AuditEvent`: append-only, reforzado con un trigger en la base de datos.

Cada área agrega sus tablas y reglas propias que referencian `Case` (hoy: `Movement`, `Asset` y relacionadas para TI).

## Alternativas consideradas

| Opción | Motivo de descarte |
|---|---|
| Un sistema separado por área | Repite firma, alertas, tareas y permisos cuatro veces. |
| Microservicios por módulo | Costo operativo alto para una instancia de 2 GB y un equipo pequeño. |
| Solo equipamiento, extender después | Obliga a rehacer el modelo al entrar Jurídica. |

## Consecuencias

- Las áreas nuevas reutilizan el núcleo y solo desarrollan su dominio.
- Los expedientes reservados (sumarios) usan `Case.confidential` y reglas de acceso más estrictas; el diseño de esos permisos queda pendiente de validación con Jurídica.
- Los plazos legales y las firmas de actas de Jurídica no se automatizan sin validación del área.
- Hay que vigilar memoria y conexiones de la instancia al sumar módulos.
