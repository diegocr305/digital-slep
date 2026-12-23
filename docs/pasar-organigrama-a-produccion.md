# Pasar usuarios y organigrama de QA a producción

Evita volver a armar el organigrama y los usuarios a mano en producción. Lo hace la administración de la plataforma (`ADMIN_PLATAFORMA`).

## En el ambiente de origen (QA)
1. **Administración → Cargar organigrama → «Pasar el organigrama entre ambientes»**:
   - **Exportar el organigrama (Excel):** libro con las hojas *Unidades*, *Integrantes* y *Roles por unidad*. Cada unidad lleva un `codigo` estable; si no tenía, se genera a partir de su nombre y su ruta.
   - **Exportar los usuarios (CSV):** mismo formato de la carga masiva (`run;nombre;correo;cargo;unidad;roles;activo;jefatura_run`). **No incluye** las cuentas de prueba «(prueba QA)». También está en Administración → Usuarios.
2. Revise los archivos antes de llevarlos: traen RUN, correos y perfiles reales. No los suba a Git ni los envíe por correo abierto.

## En el ambiente de destino (producción)
Siempre en este orden, y siempre con **vista previa** antes de importar:
1. **Organigrama:** «Revisar el libro» → «Importar el libro». Crea las unidades y su árbol.
2. **Usuarios:** Administración → Usuarios → Carga masiva → «Vista previa» → «Importar». Las personas quedan en su unidad (si existe, no se duplica) y con su jefatura.
3. **Organigrama otra vez:** el mismo libro. Ahora que las personas existen, se asignan jefaturas de unidad, responsables y roles por unidad.

## Qué hace y qué no hace
- Importar es repetible: crea y actualiza; **nunca borra** unidades, integrantes ni roles. Lo que ya existe en destino y no está en el archivo, no se toca.
- Una persona que aún no existe en destino se **omite con una advertencia** (no es un error).
- Los errores (código repetido, padre inexistente, ciclo, tipo o rol inválido) detienen la importación completa y se listan por fila.
- Las unidades se reconocen por `codigo`; si en destino hay una unidad sin código con el mismo nombre, se adopta en lugar de duplicarla.
- Los usuarios que no son de prueba pero tienen un perfil de administración (`ADMIN_PLATAFORMA`) también viajan en el CSV. **Revise la vista previa** y quite del archivo a quien no deba tener ese perfil en producción.
- Las exportaciones y las importaciones quedan en la auditoría (`user.export`, `org.export`, `org.import`).
- El CSV de usuarios admite hasta 6.000 filas por carga.