# Presupuesto: checklist para afinar el CDP con el Área de Presupuesto

Para revisar con Jocelyn González y el equipo del Área de Presupuesto (Subdirección de Planificación y Control de Gestión). El sistema ya funciona con una configuración **provisional**: la columna del medio dice qué hace hoy, y la última queda para la respuesta del área. Cada respuesta se traduce en un ajuste puntual, sin rehacer el módulo.

Cómo usarlo: imprimir o abrir en pantalla, marcar `[x]` lo que el área confirma tal como está y anotar el cambio donde no.

## 1. Numeración (lo más importante)

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 1.1 | **N.º del CDP**: ¿es un correlativo por año, o uno por año y programa (P01 y P02 separados)? ¿Reinicia cada año? | Correlativo por **año y programa**. Propone el siguiente (máximo + 1) y Presupuesto lo puede cambiar. No se repite dentro de año y programa. | Respuesta parcial: es correlativo **anual** y los números no se guardan (se asignan a medida que caen las solicitudes). **Pendiente:** ¿P01 y P02 comparten secuencia? ¿se asigna al llegar a Presupuesto? |
| 1.2 | ¿En qué momento se asigna el número: al preparar el borrador o al enviarlo a firma? | Al **enviarlo a firma**. Si un firmante lo devuelve, conserva el mismo número. | |
| 1.3 | Un CDP anulado o reemplazado: ¿el número se reutiliza o queda en el libro como anulado? | **No se reutiliza.** Queda en el libro con su estado. | |
| 1.4 | ¿Cómo se escribe el número: `292`, `0292` o `01`? (la planilla usa `01`; los certificados, `292`). | Número entero, sin ceros a la izquierda. | |
| 1.5 | **N.º de formulario** (por ejemplo «Form N.º 205-2026 P02»): ¿quién lo asigna, con qué criterio y en qué momento? ¿Es el mismo correlativo que el CDP? (en los correos se mezclan: «Form 292» con «CDP 292» y «Form 205 P01» con «CDP 292 P02») | La solicitud recibe un código **interno** `SC-AAAA-NNNN`. Presupuesto puede registrar el N.º de formulario a mano. No se supone ninguna regla. | |
| 1.6 | **Folio presupuestario**: ¿quién lo crea y cuándo? ¿Cada folio corresponde a una sola imputación o puede tener varias? (en 2026 hay 29 folios y 23 imputaciones) | Texto que escribe Presupuesto. No se valida contra una lista. | |
| 1.7 | **N.º de compromiso, OC o REX**: ¿se registran después en el sistema o solo en la planilla? | **Fuera de alcance:** el módulo llega hasta la emisión del CDP. | |

## 2. Firma y calidades

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 2.1 | ¿Quiénes pueden firmar por **Presupuesto** (profesional, encargada) y por la **Subdirección de PyCG** (titular, subrogante)? | Se registran en *Administrar Presupuesto > Firmantes*, cada uno con su **calidad** y, si es subrogancia, su **vigencia**. | |
| 2.2 | ¿El orden de firma es primero Presupuesto y luego la Subdirección? | Sí, en ese orden. | |
| 2.3 | Cuando una misma persona ocupa dos cargos (hoy la encargada de Presupuesto también es subdirectora subrogante): ¿puede firmar el mismo CDP **dos veces, una en cada calidad**? | **Sí.** El sistema le muestra «Vas a firmar como: …» en cada firma, deja la calidad en el PDF, en la constancia y en la bitácora, y marca que es la misma persona. | |
| 2.4 | En ese caso, ¿hace falta citar el acto que acredita la subrogancia (resolución)? ¿Dónde debe aparecer? | No se pide. Solo se registra la calidad como texto. | |
| 2.5 | ¿Alcanza la **firma electrónica simple** (ingreso con ClaveÚnica y constancia con código QR) o el CDP exige **firma electrónica avanzada** (FirmaGob)? | Firma electrónica simple. FirmaGob está pendiente de credenciales. | |
| 2.6 | ¿Quien hizo la solicitud puede firmar el CDP de su propia solicitud? | **No.** El sistema lo bloquea. | |
| 2.7 | ¿El texto de la declaración al firmar debe llevar una redacción específica? | Texto genérico de firma electrónica simple más «Firmo en calidad de …». | |

## 3. Visaciones de la solicitud (antes de llegar a Presupuesto)

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 3.1 | La ruta es: quien solicita → jefatura directa → subdirector o jefe del centro de responsabilidad → Presupuesto. ¿Es correcta para todas las unidades? | Sí. Si la jefatura directa ya es el responsable del centro, hay **una sola** visación. Se calcula con el organigrama. | |
| 3.2 | **Subrogancias** de jefaturas y subdirecciones (vacaciones, licencias): ¿cómo se derivan hoy? | Si la jefatura está inactiva, sube a la siguiente. **No hay subrogante vigente configurable.** | |
| 3.3 | ¿Cuándo se necesita visación de **UATP** u otra unidad? | Solo una casilla informativa; no genera una visación. | |
| 3.4 | Compra **fuera del PAC**: el formulario actual exige autorización de la Subdirección de Administración y Finanzas (DAF). ¿Debe agregarse como visación? | Solo exige adjuntar la justificación. | |
| 3.5 | Si Presupuesto devuelve una solicitud y el requirente solo agrega un adjunto, ¿deben repetirse las visaciones? | **No.** Solo se repiten si cambia lo sustantivo (programa, subvención, nombre, productos y montos, PAC o las bases técnicas). | |
| 3.6 | **Establecimientos:** hoy quedan fuera porque canalizan sus compras por su PAC y el PME. ¿Cómo se incorporarán después (¿quién pide por ellos: UATP, Servicios Generales, TI?) | Fuera de alcance por ahora. | |

## 4. Requisitos de la solicitud

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 4.1 | ¿Qué debe estar completo para poder enviar una solicitud? | **Obligatorio:** bases técnicas o TDR, y al menos un producto. Si la subvención es **SEP**, evidencia del PME. Si está **fuera del PAC**, la justificación. Si está en el PAC, el código del PAC. | |
| 4.2 | ¿Hay otros adjuntos obligatorios según la subvención (PIE, FAEP, mantención, JUNJI) o según el monto? | No. | |
| 4.3 | ¿Cómo se define si la compra es P01 o P02? ¿Quién lo decide? | Lo elige quien solicita. Si el nombre dice «P01» y se eligió P02, el sistema avisa a Presupuesto (no bloquea). | |
| 4.4 | Montos: ¿se piden siempre netos más IVA? ¿Qué compras son exentas? | Precio neto, IVA de 19 % automático y casilla «exenta». El servidor recalcula siempre los montos. | |
| 4.5 | **Compras similares / fraccionamiento:** ¿quieren una alerta cuando existe una compra parecida del mismo año? ¿Con qué criterio (mismo objeto, proveedor, RBD)? | No hay alerta. | |
| 4.6 | ¿La solicitud necesita plazos de revisión (por ejemplo, 3 días hábiles) y recordatorios? | Sin plazos. La campanita y el resumen diario avisan lo pendiente. | |

## 5. Saldo y control presupuestario

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 5.1 | ¿De qué sistema o planilla sale el **saldo oficial** y quién lo consulta? | Presupuesto **ingresa** el total, lo comprometido y el saldo calculado, indica la fuente y la fecha, y **adjunta el respaldo**. No hay cálculo automático entre CDP. | |
| 5.2 | ¿Quieren que el sistema lleve el saldo por folio e imputación y **bloquee** cuando no alcanza, sin que Presupuesto lo digite? | No. Sí bloquea si el saldo calculado con lo ingresado es negativo. | |
| 5.3 | En ese caso, ¿cuándo se **reserva, compromete y libera** el saldo? (al emitir, al comprometer, al anular) | Sin afectación automática. | |
| 5.4 | La planilla 2026 tiene 39 filas con saldo final negativo: ¿son errores, filas de distribución o realmente falta saldo? | — | |
| 5.5 | **Compras de varios años:** ¿cómo se certifican? | Un certificado por año de ejercicio. | |
| 5.6 | ¿Qué es «VS» y «AC» en la columna RBD de la planilla? ¿Hay otros códigos de nivel central? | Se aceptan como texto. | |
| 5.7 | ¿Qué catálogos hay que mantener y quién los carga? (código PAC del año, imputaciones con su glosa, ley de presupuestos de cada año) | Se cargan en *Administrar Presupuesto > Catálogos*. Sin la ley del año el sistema **no deja emitir**. | |

## 6. Contenido del certificado

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 6.1 | ¿El formato actual (encabezado, texto legal, tabla de montos, distribución por RBD y firmas) debe mantenerse idéntico? ¿Algo que agregar o quitar? | Reproduce el formato de los CDP vigentes. | |
| 6.2 | El **identificador del Estado** `PE-SER-00605`: ¿es fijo? | Fijo. | |
| 6.3 | **Observaciones:** hoy suelen decir «Se comprometió el gasto total de $X en el presupuesto del programa 02 para el año 2026». ¿Se escribe siempre así? | Campo libre. | |
| 6.4 | El texto legal cita la ley de presupuestos del año. ¿Es siempre «De conformidad a la Ley N.º …»? | Usa el nombre de la ley registrado en el catálogo. | |

## 7. Rectificación y anulación

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 7.1 | Para corregir un CDP emitido, ¿se emite uno nuevo que lo reemplaza o se anula y se hace otro? | Ambas: **Rectificar** crea uno nuevo (el anterior vale hasta que el nuevo se emita y entonces queda «Reemplazado»), y **Anular** lo deja sin efecto con su motivo. | |
| 7.2 | ¿Quién puede anular o rectificar y quién debe autorizarlo? | Cualquier persona con perfil Presupuesto, con motivo obligatorio y registro en la bitácora. | |
| 7.3 | ¿Hay que avisar a Compras si un CDP se anula o reemplaza? | Avisa por correo al requirente. | |

## 8. Entrega a Compras

| # | Pregunta | Qué hace el sistema hoy | Respuesta del área |
|---|---|---|---|
| 8.1 | Por ahora el paquete (formulario, CDP y bases técnicas) se envía **por correo** a Compras. ¿A qué casilla o personas? | Cuando el CDP queda emitido, el sistema avisa al requirente, a quienes visaron y al analista asignado, y deja descargable el CDP firmado y los adjuntos. El envío a Compras es manual. | |
| 8.2 | ¿Quieren que más adelante el sistema envíe ese paquete automáticamente y registre el acuse? | Fuera de alcance. | |

## 9. Historial y datos para cargar

| # | Pedido | Para qué |
|---|---|---|
| 9.1 | Planilla de CDP **más reciente** (la entregada llega al N.º 153 y los PDF al 292) | Cargar el libro de 2026 |
| 9.2 | Planillas de **2025 y años anteriores** | Libro histórico y numeración |
| 9.3 | Lista de **imputaciones** con su glosa (subtítulo, ítem, asignación) | Catálogo |
| 9.4 | Códigos del **PAC** vigente | Catálogo |
| 9.5 | Nombre de la **ley de presupuestos** de cada año | Catálogo |
| 9.6 | Nombres y calidad de **quiénes firman** (Presupuesto y Subdirección) y desde cuándo | Firmantes |
| 9.7 | Personas que tendrán el **perfil Presupuesto** (analistas y encargada) | Usuarios |
| 9.8 | Algunos CDP anulados o con rectificación de ejemplo | Probar esos casos |

## 10. Qué sigue después de las respuestas

1. Se ajustan los puntos marcados (numeración, rutas, requisitos).
2. Se cargan los catálogos y el historial.
3. Piloto en QA con 3 o 4 solicitudes reales ficticias, con el equipo de Presupuesto probando el flujo completo (solicitar, visar, revisar, emitir y firmar).
4. Recién entonces se despliega en producción.
