# FirmaGob (firma electrónica avanzada)

Referencia: Manual de Integración API FirmaGob v.17 (`../../manuales/firmagob/manual-api-firma.pdf`) y los manuales de operador, autoridad, ministro de fe, habilitación y segundo factor.

## Ambientes

| Ambiente | URL API | Credenciales | Validez |
|---|---|---|---|
| **TEST** | `https://api.firma.cert.digital.gob.cl/firma/v2/files/tickets` | Datos genéricos del manual (sección 2): `api_token_key=sandbox` y un secreto común. Titulares de prueba: RUN 11111111 "Propósito General" (atendida, con OTP de la semilla del Anexo A) y RUN 22222222 "Desatendido" | **Ninguna** (solo integración) |
| **Producción** | `https://api.firma.digital.gob.cl/firma/v2/files/tickets` | `api_token_key` y secreto de la aplicación registrada "SLEP Valparaíso Digital" | Firma electrónica avanzada |

`https://ra.firma.cert.digital.gob.cl` es la autoridad de registro del ambiente de **certificación**. Para probar la API **no se necesita**: el manual publica los datos de prueba.

`https://firma.digital.gob.cl` sirve para gestionar certificados en producción: el operador de la institución habilita a los firmantes y sus propósitos (manual del operador).

## Protocolo (verificado contra TEST el 3 de diciembre de 2026)

- `POST` con un JSON que lleva `api_token_key`, `token` y `files[]` (PDF en base64 con su SHA-256).
- `token` es un JWT **HS256** firmado con el secreto de la aplicación. Contiene:
  - `run`: sin puntos, guion ni dígito verificador;
  - `entity`: el nombre de la institución **tal como figura en la RA**;
  - `purpose`: el propósito **tal como figura en la RA**;
  - `expiration`: hora chilena, máximo 30 minutos.
- Cabecera `OTP` solo en firma **atendida**. Tras 5 OTP erróneos se bloquea la solicitud (error 429).
- Máximo 5 MB por solicitud. FirmaGob **no guarda** los documentos ni agrega código de verificación. SLEP Digital ya los almacena y les pone su QR.

Implementación: `apps/api/src/signatures/firmagob.client.ts`. Verifica que el documento devuelto corresponda al enviado (`checksum_original`) y que traiga una firma PDF (`/ByteRange`).

Prueba desde el servidor o el equipo de desarrollo:

```bash
node dist/scripts/firmagob-test.js test desatendida                # TEST, sin OTP
node dist/scripts/firmagob-test.js test atendida <OTP>             # TEST, OTP de la semilla de prueba
node dist/scripts/firmagob-test.js production atendida <OTP> <RUN sin DV> "<Propósito>" --confirmo-firma-real
```

Resultado en TEST: HTTP 200, `documentStatus=FIRMADO`, hash del original coincidente y PDF firmado con firma PAdES incrustada (`/ByteRange`).

## Lo que falta para producción

1. **Secreto de la aplicación.** El correo de registro trae el `Token Key` (`api_token_key`); el JWT necesita además el **secreto**. Confirmar que llegó o pedirlo a FirmaGob.
2. **Nombre exacto de la entidad** y de los **propósitos** en la RA. Se ven en https://firma.digital.gob.cl.
3. **Firmantes habilitados:** cada persona que firme con FEA necesita un certificado vigente en FirmaGob y su OTP configurado (`configuracion-2do-factor.pdf`). La firma desatendida requiere un certificado y una autorización específicos.
4. **Decisión de Jurídica:** qué documentos requieren FEA y quién firma. Por ejemplo, la firma simple para el funcionario y la FEA para la jefatura de TI, o FEA para actas de sumario.
5. **Integración en el flujo:** que el firmante ingrese su OTP en SLEP Digital, se firme el PDF y se guarde aparte con su hash y código de verificación. El adaptador ya está; falta conectarlo según la decisión del punto 4.

Las credenciales van solo en `.env` (`FIRMAGOB_API_TOKEN_KEY`, `FIRMAGOB_SECRET`, `FIRMAGOB_ENTITY`). No se envían por chat ni correo.
