# Diseño de la interfaz

La interfaz sigue el **UI Kit v3.0.1 del Gobierno de Chile** (Gobierno Digital). El kit es solo un archivo de Figma, sin código; los PDF exportados viven fuera del repositorio en `../sources/kit-digital/kit`.

## Dónde está cada cosa
| Qué | Dónde |
|---|---|
| Colores, tipografías, espaciado, radios | `apps/web/src/styles/tokens.css` |
| Clases de botón, campo, pestaña y tabla | `apps/web/src/styles/index.css` |
| Componentes (botones, campos, chips, alertas, tabla, paginación, pestañas, pasos, migas, encabezado, menú, pie) | `apps/web/src/components/ui/index.tsx` |
| Íconos (SVG en línea, sin cargar fuentes externas) | `apps/web/src/components/ui/icons.tsx` |
| Guía de estilo viva | `/guia-de-estilo` (pública) |

## Reglas
- Botón primario `#0051A8` (hover `#003B8D`, activo `#002673`), rectangular, texto en negrita y ícono ⊕ a la derecha; foco con contorno naranja `#FFBE5C`; área mínima 44 px.
- Campos con etiqueta fija arriba, descripción opcional, borde oscuro y ayuda en negrita; el error pinta etiqueta, borde y ayuda de rojo.
- Títulos de página en Roboto Slab; texto en Roboto, mínimo 16 px en párrafos.
- Encabezado y menú lateral azul marino `#092039`; opción activa en píldora azul. La campana muestra las solicitudes por firmar.
- Botones de accesibilidad en las migas: alto contraste y tamaño de texto (A- / A+); se recuerdan en el navegador.
- La política de seguridad (CSP) no permite estilos en línea: los estilos van en clases, nunca en el atributo `style`.
- Las fuentes (`@fontsource/roboto` y `roboto-slab`) se sirven desde la propia aplicación.