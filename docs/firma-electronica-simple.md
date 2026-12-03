# Firma electrónica simple y verificación por QR

## Base legal (Ley N° 19.799, texto en `../../manuales/normativa/`)

- **Art. 2 f) Firma electrónica:** "cualquier sonido, símbolo o proceso electrónico, que permite al receptor de un documento electrónico identificar al menos formalmente a su autor".
- **Art. 2 g) Firma electrónica avanzada:** certificada por un prestador acreditado, bajo control exclusivo del titular (FirmaGob).
- **Art. 7:** los documentos de órganos del Estado suscritos con firma electrónica son válidos como los de papel. Requieren **avanzada** solo para tener la calidad o los efectos de instrumento público.

**Pendiente institucional:** Jurídica debe definir qué tipos de documento admiten firma simple y cuáles requieren avanzada. El sistema registra el tipo de firma por documento (`Document.signatureStatus`), así que cada tipo puede tener su propia regla.

## Cómo funciona

1. TI aprueba el movimiento y pulsa **Iniciar firma electrónica simple**.
   - Se genera el acta FINAL, congelada, con código QR y código de verificación.
   - Quedan designados como firmantes el funcionario y el integrante de TI que inicia. Este último no puede ser el mismo funcionario del acta.
2. Cada firmante entra con **su** ClaveÚnica, revisa el acta y acepta la declaración. La firma se rechaza si:
   - quien firma no es un firmante designado, o ya firmó;
   - el documento cambió desde que lo revisó (se compara el SHA-256 exacto);
   - su autenticación con ClaveÚnica tiene más de `FES_MAX_AUTH_AGE_MINUTES` (30 minutos por defecto). En ese caso se le pide volver a ingresar y regresa a la misma acta.
3. Con la última firma, el sistema:
   - agrega una página de **constancia** al acta, con firmantes, fechas, método de autenticación, hash, QR y alcance legal;
   - guarda el PDF firmado **aparte** del original, cada uno con su hash;
   - aplica la custodia de los equipos.

Evidencia guardada por firmante (`SignatureSigner`): usuario, hash del documento firmado, método y momento de la autenticación, IP, navegador, declaración aceptada y fecha y hora. La auditoría registra cada paso.

Si el funcionario no puede ingresar (por ejemplo, porque ya dejó el Servicio y está inactivo), se usa la **firma manuscrita**: se genera el acta final, se imprime, se firma y se sube el escaneo. Ese documento también lleva QR verificable.

## Verificación pública: `https://digital.slepvalparaiso.gob.cl/verificar/CODIGO`

- Se abre sin iniciar sesión, desde el QR del acta o escribiendo el código (16 caracteres, por ejemplo `ABCD-EFGH-JKMN-PQRS`).
- El código tiene 80 bits aleatorios y no es secuencial. Nginx limita las consultas por IP, lo que impide recorrer códigos en masa.
- **Muestra:**
  - el estado: firmado, pendiente o anulado;
  - el tipo de firma;
  - los firmantes, con nombre, calidad, RUN enmascarado, fecha y hora, y método de autenticación;
  - los hashes del original y del firmado;
  - el historial;
  - un resumen de los equipos (cantidad y tipo).
- **No muestra:** RUN completo, correos, números de serie, IP ni el PDF.
- **Comprobar un archivo:** el navegador calcula el SHA-256 del PDF que tiene la persona y lo compara con el registrado. El archivo no se sube a ningún servidor.

## Ambientes de prueba

- Con identidad simulada (desarrollo), la constancia y la verificación declaran "identidad simulada, sin validez de firma".
- Con ClaveÚnica sandbox o QA, declaran "ambiente de pruebas".
- La URL del QR usa `APP_BASE_URL`. En producción es `https://digital.slepvalparaiso.gob.cl`.

## Pendiente

- Política por tipo de documento (simple o avanzada), según lo que defina Jurídica.
- Firma electrónica avanzada con FirmaGob (`FirmaGobProvider`), cuando estén las credenciales.
- Avisos por correo a los firmantes. Hoy ven sus firmas pendientes en **Inicio**.
