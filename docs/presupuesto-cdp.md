# Presupuesto: solicitudes y emisión de CDP

Análisis para el módulo de Presupuesto de SLEP Digital. Fuentes revisadas (fuera del repositorio, en `sources/presupuesto`): el formulario de solicitud de compra 2026, la planilla «P02 CDP Año 2026», cuatro CDP emitidos en PDF, dos formularios firmados, un TDR, siete hilos de correo y los dos levantamientos internos. Este documento no copia datos personales; nombra cargos, no personas.

## 1. Qué es un CDP y para qué sirve

El **Certificado de Disponibilidad Presupuestaria** acredita que el Servicio tiene recursos para financiar una compra o un acto (licitación, compra ágil, honorarios, contrato). Sin CDP, Compras no puede iniciar el proceso. Lo emite el **Área de Presupuesto de la Subdirección de Planificación y Control de Gestión** y lo firman el profesional o la encargada de Presupuesto y la subdirección de PyCG (titular o subrogante).

Contenido del certificado (plantilla de la hoja «CDP»):
- Número de certificado, fecha de emisión, servicio e identificador del Estado (PE-SER-00605).
- Texto legal con la ley de presupuestos del año.
- Nombre de la actividad (con prefijo de programa, por ejemplo «P02 …»), programa (01 o 02), financiamiento (subvención).
- Folio presupuestario, código BIP o INI, imputación (subtítulo, ítem, asignación y su glosa), año de ejercicio.
- Montos: total contemplado en el presupuesto, comprometido a la fecha, comprometido por este acto y saldo final.
- Distribución por RBD y subvención, con total.
- Observaciones y firmas.

## 2. Cómo funciona hoy

1. El requirente (unidad o establecimiento) llena el **formulario Excel** «Solicitud de requerimiento de compras y/o adquisiciones» y lo envía por correo con el TDR o las bases.
2. Presupuesto revisa por correo: programa correcto (P01 o P02), evidencia PME si es SEP, aprobación UATP, si está en el PAC, montos neto e IVA, anexos completos.
3. Si falta algo, devuelve por correo. El requirente corrige y reenvía otra versión.
4. Presupuesto numera el formulario, lo devuelve **para firma y timbre** de la subdirección requirente (pestañas FORMULARIO y EVIDENCIA PME) y el requirente lo devuelve firmado, a veces en papel («lo dejé en tu escritorio»).
5. Presupuesto emite el CDP (Excel → PDF), lo firman Presupuesto y la subdirección de PyCG, y lo anota en la planilla «Resumen».
6. Presupuesto envía a Compras el paquete: formulario, CDP y TDR. Compras publica la compra ágil o licitación y responde por correo.
7. Comisión Evaluadora registra la etapa CDP de cada licitación en su propio sistema y avisa por correo.

Problemas observados en los correos:
- Formularios sin firma o sin anexo, y dudas sobre **quién tiene el trámite** («sigue tú con la tramitación»).
- Programa equivocado (P01 en vez de P02) y confusión entre **número de formulario y número de CDP** en el asunto de los correos.
- Versiones distintas del mismo documento (TDR con páginas cortadas reenviado).
- Riesgo de **fraccionamiento** revisado a mano consultando a Compras por compras similares.
- Seguimiento solo por correo: el requirente pregunta «¿en qué estado está?».

## 3. Lo que muestra la planilla «P02 CDP Año 2026»

Hoja «Resumen» (libro de CDP), 25 columnas: N.º CDP, fecha, actividad, financiamiento, RBD, nombre, folio presupuestario, subvención, imputación (subtítulo, ítem, asignación), monto a comprometer, observaciones, total presupuestado, comprometido a la fecha, comprometido por el acto, saldo final, código BIP/INI, N.º formulario, N.º requerimiento, N.º compromiso, OC/REX, PAC y otras observaciones.

Perfil del corte revisado:
- 152 CDP con 322 filas: un CDP puede tener varias filas, una por RBD o fuente (11 CDP están distribuidos).
- 342 filas más con número reservado y sin datos.
- 29 folios presupuestarios y 23 imputaciones distintas; el subtítulo 22 (bienes y servicios) concentra casi todo.
- Financiamiento escrito a mano, con combinaciones como «REGULAR / SEP / PIE». RBD «VS» o «AC» para compras del nivel central.
- **Solo 24 filas tienen OC/REX** y 8 tienen N.º de compromiso: el cierre del ciclo con Compras no se registra.
- **39 filas con saldo final negativo**, probablemente en filas de distribución donde el saldo no aplica, o errores. Hay que revisarlo con Presupuesto.
- Los PDF revisados llegan al CDP 292 y la planilla al 153: la planilla entregada es un corte anterior o hay otra planilla vigente.
- Dos CDP sobre el mismo folio e imputación muestran que el «comprometido a la fecha» de uno ya incluye el monto del anterior. El saldo se calcula encadenando los CDP del mismo folio.

Catálogos que trae el formulario (hoja oculta «DATOS»): 66 establecimientos y los jardines VTF (códigos 5101xxx), programas (01, 50 y el P02), subvenciones (REGULAR, PIE, SEP, MANTENCIÓN, JUNJI, FAEP, PRO-RETENCIÓN), causales de trato directo (Art. 10) y compra ágil, y los ID del Plan Anual de Compras (PAC).

## 4. Dónde va en la plataforma

Un módulo **Presupuesto** con su propio perfil de plataforma, igual que Planificación:

| Perfil o actor | Cómo se obtiene | Qué hace |
|---|---|---|
| **Presupuesto** (perfil de plataforma, nuevo) | Lo asigna la administración o TI en Usuarios | Bandeja de solicitudes, revisión, distribución, saldo, emisión del CDP, libro, catálogos, conciliación. Asigna analista a cada solicitud |
| Requirente | Cualquier funcionario | Crea la solicitud, adjunta, corrige lo observado, ve el estado |
| Jefatura de unidad | Del organigrama (jefatura directa del requirente, como en permisos) | Visa o devuelve |
| Subdirección requirente | Del organigrama (subdirector de la cadena) | Visa o devuelve. Reemplaza la «firma y timbre» del formulario |
| Visación UATP | Perfil dentro del módulo, cuando la regla lo exija | Visa compras que requieren aprobación técnico-pedagógica |
| Firmante del CDP | Perfil dentro del módulo (subdirección de PyCG titular y subrogante) | Firma el certificado |
| **Compras** (perfil de plataforma, nuevo, o acceso dentro del módulo) | Encargado y analistas de Adquisiciones | Recibe el paquete vigente, acusa recibo, registra proceso, OC o REX |

Separación de funciones: quien emite no visa su propia solicitud, y la subdirección requirente es un rol distinto de la subdirección que firma el CDP, aunque a veces sea la misma persona.

Lo que se reutiliza de la plataforma:
- **Organigrama y cadena de jefaturas** (`org/hierarchy.ts`): la ruta jefatura → subdirección se calcula igual que en permisos.
- **Establecimientos** del mantenedor de Planificación (RBD). Faltan los jardines VTF, que habría que agregar.
- **Archivos** (respaldos validados por su firma, hasta 10 MB) y **auditoría**.
- **Campanita, pendientes y correos institucionales** (`PendingService`, `NotifyService`).
- **PDF** del certificado con el formato institucional, como el memo de asistencia o la ficha ADP.
- **Firma**: la misma integración que permisos (firma simple ahora, FirmaGob cuando esté habilitada).

## 5. Flujo propuesto

```
Borrador → Jefatura → Subdirección requirente → [UATP si aplica] → Presupuesto (analista)
        → CDP en borrador → Firmas → Emitido → Remitido a Compras → Recibido → Con OC/REX (conciliado)
```

En cualquier etapa de visación se puede **devolver** con observación por campo (vuelve al requirente, que corrige y crea una versión nueva), **rechazar** o el requirente puede **desistir**. Un cambio de monto, programa o distribución reabre las visaciones ya dadas. Después de emitido, solo se **rectifica** (nuevo CDP que reemplaza al anterior, que queda en el historial) o se **anula** con motivo.

Cada acción guarda quién, cuándo, con qué rol, el motivo, la versión y quién sigue. El requirente siempre ve en qué etapa está y quién la tiene.

## 6. Etapas de construcción

1. **Solicitud digital y bandejas.** Formulario en pantalla con los mismos campos del Excel (programa, RBD, subvención, PME, UATP, PAC, imputación sugerida, ítems, neto, impuesto, total, despacho, adjuntos). Reglas por subvención (SEP exige evidencia PME). Visación de jefatura y subdirección, devoluciones, versiones, campanita y correo. Bandeja de Presupuesto con asignación de analista. Catálogos cargables (PAC, imputaciones, folios).
2. **Emisión del CDP.** Distribución por RBD y fuente que cuadra con el total. Saldo **acreditado por Presupuesto** (lo ingresa el analista con su respaldo, sin cálculo automático). Correlativo del CDP. PDF igual al formato actual. Firma de Presupuesto y subdirección de PyCG. Remisión del paquete vigente a Compras y acuse.
3. **Libro de CDP.** Carga de la planilla 2026 como historia, filtros por programa, folio, imputación, RBD y estado, exportación a Excel, aviso de CDP sin OC/REX, rectificación y anulación trazables. Compras registra proceso, OC o REX.
4. **Control presupuestario** (después de decidirlo con el área). Presupuesto por folio e imputación, cálculo automático de comprometido y saldo, bloqueo si no hay saldo, protección contra doble descuento si dos CDP se emiten a la vez. Requiere definir la fuente oficial (SIGFE u otra) y cuándo se reserva, compromete y libera.
5. **Integraciones** (opcional): Comisión Evaluadora por código de licitación, Mercado Público para traer OC, Ceropapel.

Las etapas 1 a 3 se pueden probar en QA con datos ficticios sin depender de ninguna decisión de la etapa 4.

## 7. Decisiones pendientes con el área

1. **Ubicación de Presupuesto.** El CDP dice «Subdirección de PyCG, Área de Presupuesto», pero en el organigrama cargado el cargo de analista de Presupuesto figura en la Subdirección de Administración y Finanzas.
2. **Quién firma el CDP** y quién subroga. Hoy firman profesional o encargada de Presupuesto y la subdirección de PyCG.
3. **Visaciones de la solicitud**: ¿jefatura y subdirección siempre? ¿Los establecimientos solicitan directamente o a través de una unidad del nivel central?
4. **Reglas por tipo**: cuándo se exige PME, aprobación UATP, justificación fuera del PAC (que autoriza la subdirección DAF) y qué adjuntos son obligatorios.
5. **Numeración**: correlativos del formulario y del CDP, ¿por programa (P01 y P02 por separado) y por año?
6. **Saldo**: en las etapas 1 a 3 lo ingresa Presupuesto con respaldo. ¿Cuál es la fuente oficial y quiere el área el cálculo automático (etapa 4)?
7. **Compras**: ¿quiénes reciben, y registran ellos el proceso, la OC y la REX en la plataforma?
8. **Planilla vigente**: la entregada llega al CDP 153; ¿existe una más reciente para cargar la historia?
9. **Saldos negativos** en 39 filas de la planilla: ¿error o filas de distribución?
10. **P01**: ¿también se emiten CDP del programa 01 con el mismo flujo?
