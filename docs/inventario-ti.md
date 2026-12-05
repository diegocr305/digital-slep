# Inventario TI: de la planilla a la plataforma

Fuente: `INVENTARIO EQUIPOS.xlsx` (fuera del repositorio, en `../sources/inventario-ti`). Análisis: `node tools/etl/inventario-xlsx-perfil.cjs <xlsx> <funcionarios.csv> [--nombres]`.

## Qué trae cada pestaña
| Pestaña | Contenido | Filas |
|---|---|---|
| Lenovo Negro | Notebooks Lenovo K14 Gen 1, entregados en marzo de 2024; incluye usuario anterior y estado | 53 |
| HP | Notebooks HP ProBook 445 G10, con activo fijo en algunos | 23 |
| Lenovo 2 y 3 | Notebooks Lenovo ThinkBook 14 G6 | 7 |
| Tablets | Apple iPad y Samsung | 19 |
| Equipos Antiguos | HP 440 G7 y 245 G8 usados (años de uso) | 14 |
| Devoluciones | Equipos devueltos, con fecha y estado | 16 |
| Desvinculado | Personas que dejaron el Servicio con equipo sin devolver | 19 |
| Faltantes | Personas con seguimiento de equipo (devuelto, entregado a otra persona, en TI...), sin serie | 27 |
| Monitores y otros | Registro de bienes por compra: orden de compra, proveedor, guía de despacho, valor, vida útil, cuenta contable, garantía (22 monitores Dell, 3 TV, 1 servidor) | 26 |
| DATOS | Listas de unidades/ubicaciones (24), sedes y estados | 28 |
| Ocultas (AutoCrat) | Automatización de Google que genera el "Acta de Cambio" con folio; la reemplaza la plataforma | |

## Hallazgos
- 145 filas con serie, **120 series distintas**: 20 series están en dos pestañas (equipos de personas desvinculadas que siguen figurando como entregados). El modelo debe tener **un registro por serie** con su historial, no una fila por hoja.
- Nombre de equipo fuera del patrón `SLEP##-INICIALAPELLIDO`: 12 de 53 en Lenovo Negro.
- RUN inválido, vacío o que no calza con la ficha de funcionarios: varios; en buena parte son errores de digitación del RUN (la persona sí está en la ficha por nombre).
- La ubicación está escrita a mano (24 valores con formato Área/Subárea, por ejemplo `GDP/Remuneraciones`). Los subniveles no existen en el organigrama de 10 unidades: se mantienen como **catálogo de ubicaciones**.
- Estados mezclados: ok, Equipo Dañado, NUEVO, USADO, ENTREGADO, ENTREGADA, EN TI, DISPONIBLE, No entregado, No devuelta.

## Modelo propuesto
- `Asset`: serie (clave), nombre de equipo, marca, modelo, color, tipo (notebook, tablet, monitor, TV, servidor), estado físico, estado operativo, sede, ubicación, accesorios, fecha de entrega, activo fijo, años de uso.
- `AssetAcquisition`: datos de la compra (orden de compra, proveedor, guía de despacho, valor, vida útil, cuenta contable, garantía, subvención). Sirve para la conciliación con Servicios Generales.
- `AssetAssignment`: custodia vigente y anteriores (el "usuario anterior" queda como asignación cerrada).
- Equipos de personas desvinculadas sin devolver: **caso de recuperación** con tarea y plazo, hasta que se devuelvan.
- Equipos entregados antes de la plataforma: asignación histórica sin acta digital; **acta de regularización** para que cada funcionario firme.

## Carga
Misma forma que el organigrama: se sube el Excel completo (todas las pestañas) o cada pestaña en CSV, se ve una **vista previa** con errores y avisos, y se aplica todo o nada. Clave por serie, así se puede repetir sin duplicar.