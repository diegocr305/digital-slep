# ADP II: ajustes pedidos por Planificación (diciembre 2026)

Fuente: `sources\planing\ADP_II (1).docx` (6 observaciones, con maquetas). Migración: `20261229000000_adp_ii_ajustes`.

| # | Pedido | Dónde quedó |
|---|---|---|
| 1 y 4 | Comentario del informante por indicador, con o sin supuesto | Campo «Comentario del informante sobre el avance del indicador» en **Cargar antecedentes** (`AdpEntry.reportComment`, hasta 2000 caracteres). El informe del supuesto ya se cargaba con «Seleccionar archivo» y «Cargar informe del supuesto» |
| 2 | Numerador y denominador del evaluador, por hito | Bloque **Evaluación de Planificación** en la misma pantalla del indicador, solo para quien revisa. Se guarda con fundamento, usuario y fecha en `AdpEntry.eval*6M` o `eval*A`. Lo informado queda en solo lectura. Cada hito es una entrega distinta: evaluar uno no toca al otro. Ruta: `POST plans/:id/indicators/:ind/eval` |
| 3 | El directivo ve el comentario de Planificación al devolver | Recuadro «Comentario de Planificación (solo lectura)» arriba del indicador, con autor y fecha, y el historial de observaciones. Sigue visible después de reenviar |
| 5 | Expediente del directivo en «Documentos» | Pestaña **Documentos**: directivo y denominación del convenio, tipos (REX de nombramiento, del convenio, de calificación, convenio firmado, modificación, designación de comisión, actas e informes, otro), año de convenio donde corresponde (calificaciones y actas), versiones anteriores conservadas y «Ver». `AdpDocument` deja de ser único por tipo. La antigua pestaña «Documentos y medios» pasa a llamarse **Medios de verificación** (sigue siendo la administración de los medios de cada indicador) |
| 6 | Vista única según el hito; semestre interno | Una sola pestaña: **Evaluación semestral** (6 meses) o **Propuesta de calificación** (anual). Calcula con lo evaluado por Planificación y, si falta, con lo informado. «Ver informe (PDF)» en ambos hitos. **«Enviar al Director Ejecutivo» existe solo en el anual**, exige todos los indicadores evaluados, guarda el PDF en el expediente (año de convenio) y deja usuario y fecha en el historial |

## Reglas

- La evaluación semestral nunca se remite al Director Ejecutivo: la API rechaza el envío con `hito=6M`.
- Quien solo informa no ve la evaluación de Planificación.
- La evaluación y la propuesta siguen siendo **solo QA** y con la regla de cumplimiento provisoria, hasta que Planificación la confirme (`docs/adp-ii-matriz.md`).
- El informe PDF distingue lo informado de lo evaluado, e incluye el comentario del informante y el fundamento completos.

## Pruebas

API: `test/adp-ii.e2e.ts` (26). Web: `features/planning/adp2/AdpIi.test.tsx` (21).

## Lo que no se tocó

El bloque «duplicado de medios de verificación del apartado general» (punto 5) no se retiró: lo que existe es la administración de los medios por indicador, que Planificación necesita. Si se refiere a otra pantalla, indicar cuál.
