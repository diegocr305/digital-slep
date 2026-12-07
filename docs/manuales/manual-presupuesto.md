# SLEP Digital · Manual de Presupuesto: solicitudes de CDP

Servicio Local de Educación Pública Valparaíso. Versión de diciembre de 2026.

El **Certificado de Disponibilidad Presupuestaria (CDP)** acredita que el Servicio tiene recursos para una compra. Sin él, Compras no puede iniciarla. Este módulo reemplaza el formulario Excel y los correos de ida y vuelta: la solicitud se llena en pantalla, la visan la jefatura y el responsable de la unidad, la revisa Presupuesto, y el CDP se emite con firma electrónica y queda todo registrado.

El módulo llega **hasta la emisión del CDP**. Después, el formulario, el CDP firmado y las bases técnicas se siguen enviando **por correo a Compras**.

Este manual tiene cuatro partes:
1. Quien solicita.
2. Quien visa (jefaturas).
3. Presupuesto (revisa, emite y administra).
4. Quien firma el CDP.

Por ahora el módulo es para el nivel central (programas P01 y P02). Los establecimientos no lo usan todavía.

---

## Parte 1. Quien solicita

Menú **Presupuesto → Solicitudes de CDP**. Cualquier funcionario puede pedir un CDP.

### 1.1 Crear la solicitud

1. Pulse **Nueva solicitud**.
2. En **La compra**: programa (P01 o P02), subvención, nombre de la compra, si está en el Plan Anual de Compras (y su código) y, si corresponde, el ID del proyecto.
3. En **Productos o servicios**: por cada uno, el detalle, la cantidad y el **precio unitario sin impuestos**. El sistema calcula el neto, el IVA de 19 % y el total. Si la compra es exenta, marque «exenta de impuestos».
4. En **Entrega**: dirección de despacho y contacto.
5. Pulse **Guardar borrador**. Recién entonces puede subir los adjuntos.

### 1.2 Adjuntar

En **Adjuntos**, elija el tipo, el archivo y pulse **Adjuntar** (PDF, Word, Excel, PowerPoint, PNG o JPG, hasta 10 MB).

| Tipo | Cuándo es obligatorio |
|---|---|
| Bases técnicas o TDR | Siempre |
| Evidencia del PME | Si la subvención es **SEP** |
| Justificación de compra fuera del PAC | Si la compra **no está** en el Plan Anual de Compras |
| Aprobación de UATP | Cuando corresponda (no es obligatorio en el sistema) |
| Otro antecedente | Opcional |

Si falta algo, el sistema lo dice al enviar y no deja continuar.

### 1.3 Enviar

Pulse **Guardar y enviar a mi jefatura**. La solicitud sigue esta ruta:

**Su jefatura directa → el responsable de su centro de responsabilidad (subdirección o jefe) → Presupuesto.**

Si su jefatura directa es a la vez el responsable del centro, hay una sola visación. Si no tiene jefatura registrada, el sistema le avisa: pida a Gestión de Personas que la registre.

### 1.4 Seguir el trámite

Abra la solicitud desde **Mis solicitudes**. Verá:
- Los pasos de la ruta y en cuál está.
- Quién tiene el trámite ahora.
- El **historial** completo: quién hizo qué, con qué calidad, cuándo y por qué.

Recibe un aviso en la campanita y por correo cuando la devuelven, la rechazan o se emite el CDP.

### 1.5 Si la devuelven

La solicitud aparece como **Devuelta para corregir**, con la observación y los campos a corregir. Edítela, agregue lo que falte y envíela de nuevo.

- Si solo agrega un adjunto o corrige un dato que no cambia la compra, **se conservan las visaciones ya dadas**.
- Si cambia el programa, la subvención, el nombre, los productos o montos, el código PAC o las bases técnicas, las visaciones **se piden de nuevo**.

### 1.6 Desistir

Mientras no esté en firma, puede **desistir** de la solicitud (con un motivo opcional). Si el CDP ya está en firma, pida a Presupuesto que lo cancele.

### 1.7 Cuando se emite el CDP

Desde la solicitud descargue el **CDP firmado (PDF)**. El PDF trae un código QR y un código de verificación: cualquier persona puede comprobar su autenticidad en la página pública **Verificar documento**. Después, envíe por correo a Compras el formulario, el CDP y las bases técnicas.

---

## Parte 2. Quien visa (jefaturas y responsables)

La campanita y **Solicitudes de CDP → Por visar** muestran lo que espera su visación. Al abrir la solicitud revise el detalle, los montos y los adjuntos. La pantalla indica en qué calidad actúa.

- **Visar**: la solicitud pasa a la etapa siguiente.
- **Devolver para corregir**: explique qué debe corregir (mínimo 10 caracteres). Vuelve al requirente.
- **Rechazar**: cierra la solicitud, con su motivo.

No puede visar su propia solicitud, ni visar fuera de turno: el responsable del centro solo ve la solicitud en su bandeja después de la visación de la jefatura directa.

---

## Parte 3. Presupuesto

Requiere el perfil **Presupuesto**, que asigna la administración o TI en **Administración → Usuarios**. Da acceso a la **Bandeja de Presupuesto** y a **Administrar Presupuesto**.

### 3.1 Administrar Presupuesto (una vez, y cuando cambie)

**Firmantes del CDP.** Registre a quienes firman, en qué firma (Presupuesto o Subdirección de PyCG) y **con qué calidad** (por ejemplo, «Encargada de Presupuesto» o «Subdirectora de PyCG (s)»). Una persona puede estar en las dos firmas y en varias calidades. Para una subrogancia, indique la vigencia. La calidad se imprime en el certificado y en la constancia de firma.

**Catálogos.** En *Catálogos* pegue una línea por registro, pulse **Vista previa** y luego **Importar**:
- **Ley de presupuestos**: `2026;Ley N°21.796`. **Sin la ley del año no se puede emitir.**
- **Imputaciones**: `22 04 002;Gastos en recursos de aprendizaje` (subtítulo, ítem y asignación). Si hay imputaciones cargadas, el CDP solo admite las del catálogo.
- **Plan Anual de Compras**: `1132470-5-PC25;Insumos y equipos tecnológicos`. Con el catálogo cargado, quien solicita elige el código de una lista.

### 3.2 Revisar una solicitud

En **Bandeja de Presupuesto → Por revisar** aparecen las solicitudes con todas sus visaciones. Puede filtrar por analista, programa o texto. Al abrir una:

1. **Tome la solicitud** o asígnela a otro analista. No puede revisar una solicitud que usted mismo hizo.
2. Revise el listado **Revisión de la solicitud** y los adjuntos.
3. Si falta algo, **Devolver para corregir** (con la observación y, si quiere, los campos). Si no corresponde, **Rechazar**.
4. Si corresponde, anote el **N.º de formulario** (opcional) y prepare el CDP.

### 3.3 Preparar y emitir el CDP

En **Certificado de disponibilidad (CDP)**:

1. Complete el **folio presupuestario**, el código BIP o INI, la imputación (subtítulo, ítem y asignación), el año de ejercicio, el **total presupuestado**, lo **comprometido a la fecha** y el **monto de este acto**. El saldo final se calcula solo.
2. Indique la **fuente del saldo** y la **fecha de la consulta**, y **adjunte el respaldo** (pantallazo o planilla).
3. Reparta el monto por RBD (o VS / AC) y fuente. La suma debe ser igual al monto del acto.
4. Pulse **Guardar borrador del CDP**. El sistema muestra lo que bloquea la emisión.
5. Elija el **N.º del CDP** (propone el siguiente del año y programa) y quién firma por Presupuesto y por la Subdirección.
6. Pulse **Asignar número y enviar a firma**.

El sistema **bloquea el envío a firma**, y lo registra en la bitácora, si: el saldo final es negativo; la distribución no cuadra; la imputación no está en el catálogo; falta la ley del año o el respaldo del saldo; el número ya existe; el firmante no está vigente o es quien hizo la solicitud.

### 3.4 Rectificar o anular

Con el CDP emitido, **Rectificar** crea un nuevo borrador que reemplazará al actual: el anterior sigue vigente hasta que el nuevo se emita, y entonces queda «Reemplazado». **Anular** deja el CDP sin efecto. Ambas piden un motivo y quedan en la bitácora y en la verificación pública.

### 3.5 Libro de CDP

En **Bandeja de Presupuesto → Libro de CDP** están todos los certificados numerados. Filtre por año, programa, estado o texto, y exporte a Excel con **Exportar a Excel (CSV)**.

---

## Parte 4. Quien firma el CDP

Cuando le toca firmar, aparece en la campanita y en **Solicitudes de CDP → Por firmar**. Al abrir la solicitud:

1. El cuadro azul indica **«Vas a firmar como: …»**: la calidad con que firma esta firma. Revísela.
2. Descargue el PDF y revíselo.
3. Marque la declaración y pulse **Firmar como …**.

La firma es una **firma electrónica simple**: debe haber ingresado con ClaveÚnica hace poco. Si el sistema se lo pide, vuelva a ingresar.

**Si firma en dos calidades** (por ejemplo, como encargada de Presupuesto y como subdirectora subrogante), el certificado lleva dos firmas suyas: el sistema se las pide una después de la otra, mostrando cada vez la calidad, y deja constancia de que es la misma persona.

Si algo no corresponde, **Devolver sin firmar** con el motivo: el certificado vuelve a Presupuesto, conserva su número y las firmas ya dadas quedan sin efecto.

---

## Preguntas frecuentes

- **No me aparece «Presupuesto» en el menú.** Todos los funcionarios ven **Solicitudes de CDP**. La Bandeja y la Administración requieren el perfil Presupuesto.
- **El sistema no me deja enviar.** Dice qué falta: normalmente las bases técnicas, la evidencia del PME (si es SEP) o la justificación (si está fuera del PAC).
- **¿Puedo cambiar una solicitud ya enviada?** No. Si la devuelven, la corrige y la reenvía; si no, pida a quien la tiene que la devuelva.
- **¿Por qué «Sin jefatura»?** Su ficha no tiene jefatura directa. Gestión de Personas la registra al cargar el organigrama.
- **¿Y las compras de los establecimientos?** Todavía no están en este módulo.
