# Cumplimiento de la Ley de Transformación Digital (Ley 21.180)

Criterio de diseño: cada procedimiento que se digitaliza en la plataforma se revisa contra esta lista antes de construirse. Fuente: [Ley de Transformación Digital, Gobierno Digital](https://digital.gob.cl/transformacion-digital/ley-de-transformacion-digital/) y la [Biblioteca de regulación](https://digital.gob.cl/biblioteca/regulacion/). Los textos de las normas técnicas y las guías de la wiki no se pudieron leer desde esta herramienta (la wiki carga con JavaScript): para afinar los requisitos, dejar los PDF en `sources/normas/`.

## 1. Lo que exige la ley

La Ley 21.180 (publicada el 11-11-2019) modifica la Ley 19.880: todo procedimiento administrativo se expresa por medios electrónicos y consta en un expediente electrónico. La ley rige desde el 9-06-2022 y se aplica por fases, sin pasar del 31-12-2027 para ningún órgano. Las fases son siete.

| Fase | Qué exige | Cómo lo cumple la plataforma |
|---|---|---|
| Preparación | Identificar y caracterizar los procedimientos (CPAT) | Hecho: catálogo CPAT cargado en «Catálogo de procedimientos» |
| Comunicaciones oficiales electrónicas | Las comunicaciones entre órganos se registran en DocDigital | El Servicio usa DOC Digital. La plataforma genera el documento con folio y código de verificación; el envío entre órganos se registra en DocDigital y su número queda anotado en el expediente |
| Inicio digital | Solicitudes y documentos entran por formularios electrónicos | Portal de establecimientos y formularios de cada procedimiento. Reemplaza Google Forms y el correo |
| Interoperabilidad | Medios que operan entre sí con estándares abiertos; no pedir lo que el Estado ya tiene | Datos de establecimiento, director y personal salen del directorio cargado, no se vuelven a pedir. Sin integraciones externas todavía |
| Notificaciones electrónicas | Por medios electrónicos, según el registro único del Registro Civil (para personas naturales y jurídicas) | Para funcionarios y establecimientos: aviso en la plataforma y por correo institucional. Para personas externas: pendiente de la norma técnica de notificaciones |
| Expedientes electrónicos | Cada procedimiento consta en un expediente, accesible al interesado | Cada solicitud es un expediente con historial, documentos, firma y constancia verificable. El interesado lo ve en su portal |
| Digitalización de papel | Lo presentado en papel se digitaliza e ingresa al expediente | Carga de documentos escaneados al expediente |

## 2. Normas técnicas

| Norma | Estado de la verificación |
|---|---|
| Decreto 4 (reglamento): forma en que los procedimientos se expresan por medios electrónicos | Título confirmado en la biblioteca de Gobierno Digital |
| Decreto 7 de 2023: seguridad de la información y ciberseguridad | Título confirmado |
| Decreto 10 de 2023: documentos y expedientes electrónicos | Título confirmado |
| Decreto 11 de 2023: calidad y funcionamiento de las plataformas electrónicas | Título confirmado |
| Decretos 8 y 9 de 2023: probablemente autenticación e interoperabilidad | Por confirmar cuál es cuál |
| Norma técnica de notificaciones | Solo se encontró el documento de consulta pública |
| Decreto 23 (microformas) y Decreto 24 (archivo electrónico del Archivo Nacional) | Título confirmado; aplican a conservación y digitalización |
| Ley 21.464 | Fija los plazos de la gradualidad |

## 3. Reglas que aplicamos a todo procedimiento

1. **Expediente electrónico único**: un registro por solicitud, con historial de cada acto (quién, cuándo, qué), documentos foliados y acceso del interesado.
2. **Autenticación**: ClaveÚnica para personas (en certificación); firma electrónica simple con constancia verificable mientras no se use FirmaGob. Si la norma exige firma electrónica avanzada para algún acto, se marca en el procedimiento.
3. **Sin papel ni copias paralelas**: no se pide por correo ni Google Forms lo que el portal puede recibir.
4. **No pedir lo que ya tenemos**: datos del establecimiento, del director y del personal vienen del directorio.
5. **Plazos explícitos** y visibles para quien solicita.
6. **Comunicación a otro órgano**: documento con folio, y su envío por DocDigital queda registrado en el expediente.
7. **Datos personales mínimos**, en especial de menores: lo que no sea necesario para resolver no se pide ni se guarda.
8. **Trazabilidad y auditoría** de cada acción (ya existe) y conservación según las reglas del Archivo Nacional (a definir).
9. **Accesibilidad**: pantallas operables con teclado y lector de pantalla.
10. **Seguridad**: acceso por perfil y por establecimiento, sin exponer expedientes de otros.

## 4. Pendiente de la normativa

- Dejar en `sources/normas/` las normas técnicas y guías de la wiki para revisar requisitos exactos (metadatos del expediente, formato de documentos, tiempos de conservación, firma).
- Confirmar si algún acto exige firma electrónica avanzada.
- Definir con Gobierno Digital cómo se registra el envío a DocDigital (manual o integración).

## 5. Cuándo un procedimiento se considera digitalizado

Según la guía de Gobierno Digital («¿Cuándo se considerará digitalizado un procedimiento administrativo?», [soporte de la Secretaría](https://gobdigitalcl.freshdesk.com/support/solutions/articles/72000637654--cu%C3%A1ndo-se-considerar%C3%A1-digitalizado-un-procedimiento-administrativo-)), debe cumplir seis condiciones. Es el criterio con que se revisa cada trámite de la plataforma.

| Condición | Qué cumple SLEP Digital hoy |
|---|---|
| Comunicaciones oficiales por DocDigital | La carta sale con folio; el número del envío se anota a mano en el expediente |
| Autenticación oficial (ClaveÚnica o Clave Tributaria) | Ingreso con ClaveÚnica, en certificación |
| Expediente electrónico con acceso permanente de los interesados, que guarda documentos, actuaciones, resoluciones y notificaciones | Historial por solicitud y acceso del establecimiento; faltan los adjuntos del formulario |
| Interoperabilidad: obtener datos por la Red de interoperabilidad, sin pedirlos a las personas | Datos del directorio; sin integración con la Red todavía |
| Notificaciones por la plataforma de notificaciones | Avisos propios; la integración depende de la norma técnica |
| Plataformas electrónicas para llevar expedientes y recibir solicitudes | Portal y formularios configurables |

Los metadatos mínimos de expedientes y documentos que se transfieren al Archivo Nacional están en el documento «Metadatos mínimos» del [Archivo Nacional](https://www.archivonacional.gob.cl/sites/www.archivonacional.gob.cl/files/2023-03/Documento%20Metadatos%202022.pdf). Falta revisar si el expediente de la plataforma los cubre.