# Guía de interfaz: formularios y filtros

Reglas para que las pantallas se vean ordenadas y alineadas. Complementa el kit de diseño del Gobierno (`apps/web/src/styles`).

## 1. Campos en columnas: se alinean solos
`FormField`, `SelectField`, `TextAreaField` y `PersonSearch` llevan la clase `field`. Cuando varios campos están en una grilla (`grid ... md:grid-cols-N`), la etiqueta, el control y la ayuda de cada uno ocupan **las mismas filas que las de sus vecinos** (subgrid, regla `.grid:has(> .field)` en `styles/index.css`). Resultado: una etiqueta de dos líneas, una descripción o una ayuda en un solo campo **no empuja** a los demás; todos los controles quedan al mismo nivel.
- Usar siempre una **grilla** para filas de campos. No hace falta agregar `items-end` ni márgenes.
- Con `flex` (por ejemplo, un formulario en línea con su botón) usar `flex flex-wrap items-end gap-*`.
- Un dato de solo lectura dentro de una fila de campos (por ejemplo, «Perfil»): contenedor `field`, etiqueta `field-label` y valor dentro de `field-static`. Queda a la altura de los controles.
- Un botón junto a campos: `<div className="self-end pb-4">` (queda abajo de la fila).
- Un campo que debe ocupar más columnas: pasar `md:col-span-2` en el contenedor del campo (en `PersonSearch`, con la propiedad `className`).
- Lo que no es un campo (botones, textos, tarjetas) ocupa la misma altura de fila y conserva su alineación (`self-end`, `self-center`).

## 2. Etiquetas cortas, detalle en la ayuda
- La etiqueta cabe en una línea: «Año de gestión», no «Año de gestión y período evaluado». El detalle va en la ayuda (`hint`) o en una línea de resumen bajo la fila.
- Las opciones de un selector se leen completas en su columna: «Año 1 · 2026–2027», no una fecha larga que se corta. Si el texto largo es necesario, dar más ancho a esa columna (`lg:grid-cols-[minmax(0,1.7fr)_...]`).

## 3. Elegir a una persona
Usar `PersonSearch` (`components/PersonSearch.tsx`): se escribe el nombre o el RUN y la lista aparece sola, sin desplegable aparte. No crear buscadores nuevos copiando el patrón anterior (cuadro de texto más selector de resultados).

## 4. Cómo comprobarlo
- Probar con la ventana ancha y con ancho de celular (390 px): en celular los campos se apilan.
- Revisar un caso con una etiqueta larga, un campo con ayuda y un botón en la misma fila.
- Las capturas se pueden sacar con Chrome sin interfaz: `chrome --headless=new --screenshot=salida.png --window-size=1060,900 pagina.html`.
