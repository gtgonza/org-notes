# Org Notes

Cuaderno minimalista de notas Zettelkasten con la intuición de Org-mode. Funciona en el navegador, también sin conexión, y se puede instalar en el iPhone con **Agregar a pantalla de inicio**.

La app publicada vive en [https://gtgonza.github.io/org-notes/](https://gtgonza.github.io/org-notes/).

## Uso local

```bash
npm install
npm run dev
```

Las notas se guardan en este navegador. No hace falta configurar nada para empezar: hay una guía rápida y una nota de ejemplo con ecuaciones. **Nueva nota** abre un borrador en el editor; si lo dejas sin escribir, se descarta. **Captura rápida** abre un recuadro para anotar algo al vuelo y lo guarda como nota nueva en Sin sección.

## Publicar en GitHub Pages

1. Sube este repositorio a GitHub.
2. En **Settings → Pages → Source**, elige **GitHub Actions**.
3. Cada push a `main` construye y publica la app en `https://gtgonza.github.io/org-notes/`.

El flujo está en `.github/workflows/deploy.yml`.

## Sincronizar en la nube con Firebase

Las notas viven primero en este navegador. Para sincronizarlas al instante entre Windows, Mac y iPhone:

1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/), activa **Authentication → Google** y **Cloud Firestore**.
2. En Authentication, añade el dominio de la app (`localhost`, `gtgonza.github.io`, etc.).
3. Publica reglas que limiten cada documento al usuario autenticado:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

4. La app ya incluye el `firebaseConfig` público del proyecto `org-notes-f3f07` en `DEFAULT_FIREBASE_CONFIG`. También puedes definirlo con `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` y `VITE_FIREBASE_APP_ID`, o guardar otro en **Ajustes → Configuración de Firebase**.
5. En la app, abre **Ajustes** y pulsa **Iniciar sesión con Google**.

La sincronización es offline-first: Firestore guarda una caché local, las ediciones se mezclan por documento con la marca `updated` y no aparecen diálogos de conflicto. Al entrar por primera vez se suben las notas y secciones que solo existían en este dispositivo. Las eliminaciones se propagan como `deleted: true`. El aviso de deshacer dura 5,5 segundos antes de confirmar el borrado en la nube.

También puedes exportar una nota en `.md` o todas en un `.zip`. El `.zip` conserva la estructura de carpetas.

## Atajos

- `Cmd/Ctrl+K` buscar, saltar, capturar o crear una nota
- `Cmd/Ctrl+P` buscar o saltar a una nota
- En Pendientes, `Lista` agrupa por fecha y `Calendario` muestra el mes
- En el editor, `[[` sugiere notas y `@` en una tarea ofrece Hoy, Mañana o una fecha
- `Cmd/Ctrl+\` contraer o expandir la barra lateral
- `Cmd/Ctrl+B` negrita, `Cmd/Ctrl+I` cursiva
- `Cmd/Ctrl+Enter` TODO / DONE
- La nota se edita en un único editor Markdown en vivo: títulos, listas, casillas, enlaces `[[...]]` y ecuaciones se ven mientras escribes
- `Tab` pliega un encabezado; en una lista, indenta el ítem
- `Shift+Tab` cicla Panorama → Contenido → Todo; en una lista, quita indentación
- `Enter` continúa viñetas, casillas y listas numeradas; en un ítem vacío indentado, sale un nivel; en un ítem vacío de primer nivel, sale de la lista
- `Backspace` al inicio de un ítem indentado quita un nivel
- El menú `...` incluye Ortografía, Exportar y el tamaño de texto

En el escritorio, la barra lateral se puede contraer a una columna estrecha de iconos. Las notas se agrupan en secciones, al estilo de un cuaderno: eliges una sección y ves sus páginas.

## Escritura y fórmulas

- Usa `Ctrl+M` (o `Cmd+M`) para insertar una fórmula en línea o convertir texto seleccionado. Añade `Shift` para crear una ecuación de bloque desde un párrafo de primer nivel.
- Haz clic en una fórmula o usa `F2` junto a ella. Escribe `\fr` o `\matrix` y pulsa `Tab` para completar. Las flechas arriba y abajo eligen sugerencias. Usa `Tab` y `Shift+Tab` para recorrer argumentos.
- `Enter` confirma, `Esc` cancela y `Shift+Enter` crea una línea dentro de una ecuación de bloque. Al salir con las flechas en los extremos se confirma la edición.
- Dentro del editor de fórmulas, `Alt+Shift+1` guarda el fragmento seleccionado o la fórmula completa en este navegador. `Alt+1` lo inserta. Hay nueve posiciones, del 1 al 9. Guarda una fórmula vacía para quitar un atajo.
- Pega con `Ctrl+Shift+V` para omitir el formato de origen. Los datos tabulados de varias filas pegados normalmente quedan en un bloque de código que conserva las columnas y las celdas vacías.

## Pruebas del editor

Con las dependencias instaladas mediante `npm ci`, ejecuta `npm test` y luego `npm run test:e2e`.
La segunda orden compila la aplicación y levanta temporalmente una copia local. Usa Chromium de Playwright
(`npx playwright install chromium`) o define `CHROME_PATH` con la ruta al ejecutable de Chrome.

Las pruebas crean notas ficticias en perfiles temporales del navegador. Cubren listas anidadas,
selección, ecuaciones, plegado, sugerencias, deshacer y rehacer, pegado, exportación y recarga.
También simulan una sesión con 40 párrafos y una biblioteca de 10.000 notas.
La prueba prolongada ejecuta 120 rondas de edición y adelanta el reloj del navegador un minuto por ronda.
Comprueba el orden y el contenido tras recargar. No mide dos horas de uso en tiempo real.
Para probar escritura, fórmulas y pegado en tres motores, instala también Firefox y WebKit
con `npx playwright install firefox webkit` y define `WRITING_ENGINES=chromium,firefox,webkit`.
El ensayo de escritura compara el tiempo total de ingresar 80 caracteres en notas de 20 y 1.000
párrafos. Las muestras individuales miden desde el evento de teclado hasta la tarea programada tras
la entrada. Incluyen esperas del navegador y no miden el instante en que la pantalla termina de dibujar.
Para comparar versiones, usa el mismo equipo y navegador, alterna las compilaciones y toma la mediana.
