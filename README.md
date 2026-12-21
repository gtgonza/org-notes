# Org Notes

Cuaderno minimalista de notas Zettelkasten con la intuición de Org-mode. Funciona en el navegador, también sin conexión, y se puede instalar en el iPhone con **Agregar a pantalla de inicio**.

La app publicada vive en [https://gtgonza.github.io/org-notes/](https://gtgonza.github.io/org-notes/).

## Uso local

```bash
npm install
npm run dev
```

Las notas se guardan en este navegador. No hace falta configurar nada para empezar: hay una guía rápida, un Inbox y una nota de ejemplo con ecuaciones.

## Publicar en GitHub Pages

1. Sube este repositorio a GitHub.
2. En **Settings → Pages → Source**, elige **GitHub Actions**.
3. Cada push a `main` construye y publica la app en `https://gtgonza.github.io/org-notes/`.

El flujo está en `.github/workflows/deploy.yml`.

## Sincronizar con un repositorio privado

La app pública no guarda tus notas. Para copiarlas a GitHub:

1. Crea un repositorio **privado** distinto, por ejemplo `notas-privadas`.
2. Crea un token fine-grained limitado a ese repositorio, con permiso **Contents: Read and write**.
3. En la app, abre **Ajustes**, indica `owner/repo`, la rama (`main`) y el token.
4. Deja activada **Sincronización automática** y pulsa **Guardar**. También puedes usar **Sincronizar ahora**.

El token se queda en `localStorage` de este dispositivo y solo se envía a `api.github.com`. Con la sincronización automática, la app baja cambios al abrir, al volver a la pestaña y cada pocos minutos, y sube tus ediciones tras una breve pausa. Varios archivos se guardan en un único commit. Los colores de sección, Destacadas y carpetas vacías viajan en `.org-notes.json`. Si la misma nota cambió en dos dispositivos, la app pide qué versión conservar.

También puedes exportar una nota en `.md` o todas en un `.zip`. El `.zip` conserva la estructura de carpetas.

## Atajos

- `Cmd/Ctrl+K` buscar, saltar o crear una nota
- `Cmd/Ctrl+P` buscar o saltar a una nota
- En Pendientes, `Lista` agrupa por fecha y `Calendario` muestra el mes
- En el editor, `[[` sugiere notas y `@` en una tarea ofrece Hoy, Mañana o una fecha
- `Cmd/Ctrl+\` o `Cmd/Ctrl+B` contraer o expandir la barra lateral
- `Cmd/Ctrl+Enter` TODO / DONE
- `Tab` pliega un encabezado; en una lista, indenta el ítem
- `Shift+Tab` cicla Panorama → Contenido → Todo; en una lista, quita indentación
- `Enter` continúa viñetas, casillas y listas numeradas; en un ítem vacío, sale de la lista
- `Cmd/Ctrl+E` Editar / Vista

En el escritorio, la barra lateral se puede contraer a una columna estrecha de iconos. Las notas se agrupan en secciones, al estilo de un cuaderno: eliges una sección y ves sus páginas. Al sincronizar con GitHub, cada sección es un directorio real del repositorio.
