# Manual para establecimientos

Servicio Local de Educación Pública Valparaíso. Versión de diciembre de 2026.

Este manual es para el personal de escuelas y jardines que pide ayuda al área de Tecnologías de la Información (TI).

## Cómo ingresar
1. Abra el enlace de SLEP Digital que le entregó TI.
2. Ingrese con su **ClaveÚnica** o con su **correo institucional**.
3. Si no puede ingresar, pida a TI que revise que su cuenta esté habilitada.

Usted solo verá tres opciones: **Inicio**, **Mesa de ayuda** y **Mi establecimiento**.

## Primer paso: confirmar sus datos
1. Entre a **Mi establecimiento**.
2. Elija su **cargo** e indique un **teléfono** donde TI pueda llamarle.
3. Pulse «Guardar mis datos».

Sin este paso no se puede enviar solicitudes.

## Pedir ayuda a TI
1. Pulse «Pedir ayuda a TI» (o entre a Mesa de ayuda y elija «Nueva solicitud»).
2. Elija qué necesita: falla de computador, impresora o proyector; sin internet; correo, cuentas y claves; Office; visita técnica u otra consulta.
3. Complete el formulario y, si ayuda, adjunte una foto o un documento (PDF, Office, PNG o JPG, hasta 10 MB).
4. Pulse «Enviar solicitud».

La solicitud sale a nombre de su establecimiento y con sus datos de contacto. No hace falta escribirlos.

## Seguir su solicitud
- En **Mesa de ayuda** ve sus solicitudes, con su estado y plazo.
- Puede escribir mensajes mientras esté abierta.
- Cuando TI la deja «Resuelta», confirme que quedó bien o reábrala.
- Si TI le entrega una **clave provisoria**, la verá dentro de la solicitud durante **24 horas**. Cámbiela al ingresar. Nunca se envía por correo.

## Ficha informática del establecimiento
En **Mi establecimiento** también hay una ficha: conectividad, proveedor de internet, cantidad de computadores, notebooks e impresoras, laboratorio y encargado/a de informática. Cualquier persona del establecimiento puede completarla o corregirla. Todo es opcional. TI la usa para resolver más rápido.

## Para TI: dar acceso
En **Administrar la mesa de ayuda**, pestaña **Establecimientos**:
1. Pulse **Descargar planilla de ejemplo** para ver el formato. Es el mismo del directorio de establecimientos: `N°, RBD, Establecimiento, Director, RUT, Email Institucional, Celular, Dirección`. Puede subir el directorio tal cual.
2. Pegue la planilla en el recuadro y pulse **Revisar**. Verá cuántas filas se crean y cuáles tienen error. No se guarda nada.
3. Pulse **Cargar las filas válidas**.
4. Para habilitar a los directores que ya están en el directorio de Planificación, use **Revisar directores** y luego **Habilitar a los directores**.
5. «Quitar acceso» desactiva a la persona.

Reglas de la planilla:
- La fila con **SUBROGANTE** en Dirección queda como director/a subrogante.
- El cargo es «Director/a» salvo que la planilla traiga una columna **Cargo**.
- Se limpian espacios sobrantes en nombres. Del Celular se guarda el primer número de 9 dígitos; si trae dos números, el segundo se ignora, y si no tiene 9 dígitos no se guarda.
- Cada persona pertenece a un solo establecimiento: si el mismo RUT está en dos filas, la segunda se rechaza.
- Quien ya es funcionario/a del Servicio no se convierte en personal de establecimiento: use su cuenta habitual.
- También se acepta el formato simple `run;nombre;correo;rbd;cargo;telefono`.

## Otras cargas masivas
Cada carga masiva de archivos CSV (usuarios, saldos de permisos, directorio de establecimientos y los tres archivos del organigrama) tiene su botón de planilla de ejemplo con datos ficticios. Las cargas de Excel o JSON (inventario, convenios ADP, catálogos de planificación) y el libro de asistencia vienen de otros sistemas y no tienen planilla propia.