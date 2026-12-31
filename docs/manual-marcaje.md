# Manual de prueba: marcaje de asistencia

Para quienes prueban el marcaje de la administración central en el ambiente de pruebas (QA). Cada prueba dice qué hacer y qué debería pasar. Si lo que ve es distinto, es un hallazgo: anótelo con el formato de la sección 9 del `docs/manual-de-pruebas.md`.

> **Importante: PIN hoy, ClaveÚnica mañana.** En esta etapa de pruebas la **tableta** pide su **RUN y un PIN de 6 dígitos**, y para marcar desde el **celular** se ingresa con el **correo institucional**. Cuando ClaveÚnica esté certificada, el ingreso será con **ClaveÚnica** y el PIN dejará de ser necesario en la tableta. Lo que usted aprenda aquí (escanear el QR, marcar entrada y salida, ver sus marcas) no cambia.

## 1. Antes de empezar
- **Dirección:** https://digital-qa.slepvalparaiso.gob.cl (producción es otra: no la use para probar).
- **Datos:** todo lo que marque en QA es de prueba. No afecta su asistencia real ni su sueldo.
- **Qué necesita:**
  - Su cuenta de prueba (se la indica TI).
  - Un celular con internet y la **ubicación activada** para el navegador.
  - Estar **físicamente en las dependencias** (Blanco 937) para probar el celular. Desde otro lugar el celular rechazará la marca; es lo esperado.
- **Reglas del marcaje:** una **entrada** y una **salida** por día. La salida solo se puede marcar después de la entrada y pasados unos minutos de ella. La hora la pone siempre el servidor, no su equipo.

## 2. Funcionarias y funcionarios

### 2.1 Crear mi PIN (una sola vez)
1. Ingrese a la plataforma y abra **Marcar asistencia** en el menú.
2. En la tarjeta **PIN de la tableta**, escriba un PIN de **6 números** y repítalo.
3. Pulse **Guardar PIN**. Debe verse «PIN guardado».
- El sistema rechaza un PIN que repita el mismo número (111111), sea una secuencia (123456) o sea parte de su RUN. Tampoco use su fecha de nacimiento.
- Es personal: no lo comparta. Si lo olvida, pida a Gestión de Personas que lo restablezca y cree uno nuevo.
- Tras **5 intentos fallidos** en la tableta, el PIN se bloquea **10 minutos**.

### 2.2 Marcar en la tableta
1. Acérquese a la tableta de la entrada.
2. Escriba su **RUN** (por ejemplo, 12.345.678-5) y su **PIN**.
3. Toque **Marcar entrada** (al llegar) o **Marcar salida** (al irse).
4. Debe ver el mensaje de confirmación con su nombre y la hora. Si no es lo que esperaba, avise de inmediato.
- Con RUN o PIN equivocado verá «RUN o PIN incorrectos». Si aún no creó su PIN, hágalo primero (2.1).

### 2.3 Marcar con mi celular (sin hacer fila)
1. Abra la cámara del celular y **escanee el código QR** que muestra la pantalla de la tableta. El QR cambia solo cada pocos segundos: escanee el que ve en ese momento.
2. Se abre SLEP Digital. Si no tiene la sesión abierta, **ingrese con su correo institucional** (más adelante, con ClaveÚnica) y volverá solo a la pantalla de marca.
3. Lea la pantalla «Registrar marca»: dice si va a registrar **entrada** o **salida**. Toque **Registrar mi entrada** (o salida).
4. Cuando el celular pregunte por la **ubicación**, toque **Permitir**. Solo se consulta en ese momento, no se le sigue.
5. Debe ver **«Marca registrada»**.
- **«Está fuera del área del Servicio…»:** no está dentro de las dependencias. Acérquese o use la tableta. El mensaje indica a cuántos metros de la sede está.
- **«No se pudo obtener su ubicación porque no dio permiso…»:** active la ubicación para el navegador en la configuración del celular y repita.
- **«El código QR venció…» o «no es válido»:** escanee el QR que se ve ahora en la tableta. Una foto del QR deja de servir a los pocos segundos.
- **«El celular no logra ubicarlo con suficiente precisión…»:** salga a un lugar abierto y repita, o use la tableta.

### 2.3 b Escanear desde la app y su celular registrado
1. En **Marcar asistencia** toque **Escanear el QR de la tableta**, permita la cámara y apunte al QR. La app pasa directo a registrar la marca.
2. El **primer celular** con que marca queda registrado como su celular. En la tarjeta **Mi celular para marcar** puede ponerle nombre, registrar un segundo celular o quitar uno (hasta 2).
3. Si marca desde **otro celular**, la marca se registra igual pero queda **observada** y Gestión de Personas la revisará. Lo verá en un aviso amarillo al marcar.
4. En iPhone, Safari y la app instalada se ven como celulares distintos: marque siempre desde el mismo.

### 2.4 Tener la app en el celular (opcional)
En **Marcar asistencia** busque la tarjeta **«Tenga la app en su celular»**.
- **Android (Chrome):** toque **Instalar la app**.
- **iPhone:** abra la página en **Safari**, toque **Compartir** y elija **«Agregar a la pantalla de inicio»**.
La app es la misma plataforma, con ícono en su pantalla de inicio. No guarda sus datos en el celular y necesita internet.

### 2.5 Ver mis marcas
En **Marcar asistencia**, la tarjeta **Mis marcas** muestra, por día, su entrada y su salida, con la hora y por dónde marcó (tableta o celular). Cambie el mes con el selector. Es información personal: Gestión de Personas ve el resumen del día de todas las personas.

## 3. Gestión de Personas
Menú **Administrar marcaje** (perfil Gestión de Personas o administración):
1. **Marcas del día:** resumen de quién marcó, con la columna **Avisos** para lo que merece revisión. Cambie el día con el selector.
2. **PIN de las personas (carga masiva):** para dejar los PIN listos sin que cada persona ingrese primero.
   - **Descargar planilla:** trae a todas las personas que pueden marcar, con RUN, nombre y el estado de su PIN (sin PIN, PIN inicial o PIN propio).
   - Complete la columna **pin** (6 números) o, solo en QA, marque la opción **«usar como PIN inicial los 6 primeros dígitos del RUN»** (sin el dígito verificador) y deje la columna vacía.
   - **Subir y Revisar:** muestra qué haría, sin guardar nada. Las filas con error no se cargan y dicen el motivo.
   - **Aplicar:** deja los PIN como **PIN inicial**. Quien ya creó su propio PIN no se pisa, salvo que se marque «Reemplazar también el PIN de quien ya creó el suyo».
   - La marca hecha con PIN inicial sale en **Marcas del día** con el aviso «PIN inicial sin cambiar», y la tableta le pide a la persona que cree el suyo. Cuando lo crea, el aviso desaparece.
   - **En producción el PIN armado con el RUN no se permite**: cualquiera que conozca un RUN podría marcar por esa persona.
   - En **Marcas del día** también se ven los **intentos fallidos de PIN** por persona.
3. **Exportar:** elija las columnas y el rango de fechas y pulse **Descargar CSV**. Revise que las columnas sean las que su proceso necesita (el formato final dependerá del sistema que se licite).
4. **Contingencia y PIN:**
   - **Registrar una marca de contingencia:** para cortes de internet o una tableta caída. Elija la persona, entrada o salida, día, hora y escriba el **motivo** (mínimo 10 caracteres). Queda marcada como contingencia y en la auditoría.
   - **Restablecer el PIN de una persona:** la persona deberá crear uno nuevo.
5. Ninguna marca se edita ni se borra: una corrección se hace con una nueva marca de contingencia que deja el original.

## 4. TI
1. **Sede y geocerca:** la sede inicial es Blanco 937. Los datos de la geocerca (punto central, radio de 100 m, tolerancia de 50 m) **no se cambian sin acordarlo con Gestión de Personas**. Todo cambio queda en la auditoría.
2. **Inscribir una tableta:** en **Tabletas**, escriba un nombre (por ejemplo, «Recepción»), elija la sede y pulse **Crear tableta y código**.
   - El código aparece **una sola vez**: pulse **Copiar código**.
   - En la tableta, abra la dirección **`/tableta`** (por ejemplo, `https://digital-qa.slepvalparaiso.gob.cl/tableta`), **pegue el código** y pulse **Inscribir tableta**. Deje la pantalla completa.
3. **Si la tableta dice «no está inscrita o fue desactivada»:** en **Tabletas** pulse **Código nuevo**, cópielo y péguelo de nuevo (si la pantalla ya muestra el terminal, pulse **Volver a inscribir**). No lo escriba a mano.
4. Un código que se mostró en pantalla o en un mensaje debe cambiarse con **Código nuevo** antes de dejar la tableta en uso.

## 5. Lista de pruebas
| # | Quién | Qué hacer | Qué debería pasar |
|---|---|---|---|
| 1 | Funcionario | Crear el PIN (2.1) | «PIN guardado» |
| 2 | Funcionario | Un PIN fácil (123456 o 111111) | Lo rechaza con un mensaje |
| 3 | Funcionario | Marcar entrada en la tableta (2.2) | Confirmación con nombre y hora |
| 4 | Funcionario | Marcar entrada otra vez el mismo día | «Ya registró su entrada de hoy» |
| 5 | Funcionario | PIN equivocado 5 veces | Se bloquea 10 minutos, con aviso |
| 6 | Funcionario | Marcar salida en el celular con el QR, dentro de la oficina (2.3) | «Marca registrada» |
| 7 | Funcionario | Escanear una foto antigua del QR | La rechaza (QR vencido) |
| 8 | Funcionario | Marcar desde el celular **fuera** de las dependencias | La rechaza con un mensaje claro |
| 9 | Funcionario | Negar el permiso de ubicación | Mensaje que explica cómo activarlo |
| 10 | Funcionario | Salida sin haber marcado entrada | «Primero debe registrar su entrada» |
| 10b | Funcionario | Salida a los pocos minutos de la entrada | «Es muy pronto para registrar la salida: faltan N minuto(s)» (el mínimo lo fija la sede) |
| 11 | Funcionario | Revisar **Mis marcas** | Aparecen todas sus marcas del día (entrada y salida) con hora y por dónde |
| 12 | Funcionario | Instalar la app (2.4) | Ícono en la pantalla de inicio; abre sin barra del navegador |
| 13 | Gestión de Personas | **Marcas del día** | Aparece lo marcado; los avisos se entienden |
| 14 | Gestión de Personas | **Exportar** a CSV | Descarga con las columnas elegidas, sin fórmulas |
| 15 | Gestión de Personas | Marca de contingencia con motivo | Queda con estado de contingencia |
| 16 | Gestión de Personas | Restablecer un PIN | La persona debe crear uno nuevo |
| 17 | TI | Inscribir una tableta y desactivarla | Desactivada: la pantalla de la tableta lo informa |
| 18 | TI | Quitar internet a la tableta un momento | Muestra «Sin conexión»; no guarda marcas (se usa contingencia) |
| 20 | Funcionario | Marcar con el botón **Escanear el QR de la tableta** | Abre la cámara y registra la marca |
| 21 | Funcionario | Escanear un QR que no es de la tableta (cualquier otro) | «Ese código no es de una tableta de SLEP Digital» |
| 22 | Funcionario | Marcar desde un segundo celular sin registrarlo | Se registra, con aviso **Marca observada** |
| 23 | Gestión de Personas | Ver la marca observada en «Marcas del día» y quitar un celular en «Contingencia y PIN» | Aparece el motivo; el celular se quita |
| 19 | Funcionario de establecimiento | Abrir «Marcar asistencia» | No tiene acceso (el marcaje es de la administración central) |

## 6. Qué todavía no está (no lo informe como error)
- **ClaveÚnica:** hoy se usa el correo institucional en el celular y el PIN en la tableta. Con la certificación, el ingreso será con ClaveÚnica y el PIN dejará de usarse en la tableta.
- Comprobante de la marca por correo (falta el buzón institucional).
- Cálculo de atrasos y horas (falta la jornada y la tolerancia que confirme Gestión de Personas).
- Colación (la versión 1 tiene una entrada y una salida).
- Marcar fuera de la sede con un cometido autorizado.
- Marcar en la tableta sin internet (se usa la marca de contingencia).
- El formato del archivo de salida para remuneraciones (depende del sistema que se licite) y el acto administrativo que formaliza el mecanismo.

## 7. Preguntas frecuentes
- **¿Guardan dónde estoy?** No. El celular informa su ubicación solo al marcar, y la plataforma guarda únicamente a qué distancia aproximada estaba de la sede, no las coordenadas.
- **¿Alguien puede marcar por mí?** En la tableta se necesita su PIN personal. En el celular, su sesión y estar en el área con el QR vigente. Las marcas anómalas quedan para revisión.
- **¿Puedo cambiar o borrar una marca?** No. Si hay un error, Gestión de Personas registra una marca de contingencia con el motivo.
- **¿Qué hago si la tableta no funciona o no tengo celular?** Avise a Gestión de Personas: registra su marca de contingencia.
