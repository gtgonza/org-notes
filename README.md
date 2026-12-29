# Org Notes

Cuaderno minimalista de notas Zettelkasten con la intuición de Org-mode. Funciona en el navegador, también sin conexión, y se puede instalar en el iPhone con **Agregar a pantalla de inicio**.

La app publicada vive en [https://gtgonza.github.io/org-notes/](https://gtgonza.github.io/org-notes/).

## Uso local

```bash
npm install
npm run dev
```

Las notas se guardan en este navegador. No hace falta configurar nada para empezar: hay una guía rápida y una nota de ejemplo con ecuaciones. **Nueva nota** abre un borrador en el editor; si lo dejas sin escribir, se descarta. **Captura rápida** abre un recuadro para anotar algo al vuelo y lo guarda como nota nueva en Sin sección.

## Escritura a mano en iPad

Toca el lápiz para escribir directamente encima de la nota con el Apple Pencil. Usa **Borrar** para quitar trazos y **Listo** para volver al teclado. Los subrayados y resaltados nuevos se anclan automáticamente a los caracteres que cubres. Traza una línea aproximadamente horizontal bajo las palabras o pasa el resaltador por encima. Si la frase se reparte entre varias líneas, cada parte conserva su marca. Con el borrador puedes tocar cualquier parte para quitar el trazo completo. Los dibujos libres y las marcas anteriores mantienen su anclaje original. Al exportar a Markdown, se incluyen como imágenes junto al texto.

**Mover** permite tocar un párrafo y subirlo, bajarlo, cambiar su sangría o eliminarlo junto con las anotaciones. Deshacer recupera el texto y los trazos. Si cortas un párrafo completo y lo pegas en una línea vacía dentro de la misma nota, las marcas lo acompañan. Con teclado usa Alt + ↑ o ↓ para mover y Tab para aumentar la sangría de un párrafo.

**Círculos y flechas.** Rodea la palabra de una sola vez con el lápiz. Para una flecha, traza primero el cuerpo y después la punta cerca del extremo. También puedes elegir **Flecha** y arrastrar hasta la palabra. La app reconoce formas nuevas próximas al texto. Si no encuentra un destino claro, mantiene el dibujo libre.

**Apoyar la mano.** Los controles de la nota aparecen arriba, con el bloqueo a la derecha. **Solo Pencil** se activa al detectar el primer trazo de lápiz y recuerda tu elección en el dispositivo. Mientras escribes, bloquea los toques individuales en la nota y los controles. Levanta la punta del lápiz y desliza dos dedos juntos para desplazarte sin cambiar de herramienta. Separa o junta los dos dedos para ampliar o reducir la vista. La nota permite hasta 300 % y la hoja de dibujo hasta 250 %. Toca el porcentaje con el lápiz para volver al 100 %. El zoom de la nota es temporal y se restablece al salir del modo de escritura. Los gestos de dos dedos en una hoja requieren desactivar **Dibujar con dedo**. Para desactivar el bloqueo, pulsa **Solo Pencil** con el lápiz, toca dos veces ese botón con el dedo o presiona Escape. El bloqueo no controla gestos del sistema.

Para agregar un dibujo independiente coloca el cursor y elige el lápiz y **Insertar hoja**. El dibujo queda dentro del texto o la lista y sigue su sangría. Tócalo para editarlo. Las flechas ajustan su sangría y la cruz lo elimina. También puedes borrar el dibujo con Retroceso o como parte de una selección y recuperarlo con Deshacer. Los trazos se guardan automáticamente y se incluyen como SVG al exportar a Markdown. **Listo** vuelve al texto. Para sincronizar, actualiza la app en todos los dispositivos e inicia sesión con la misma cuenta. Evita editar la misma nota simultáneamente en dos equipos. Si se alcanza el límite de tamaño, continúa en una nota nueva.

### Pruebas de escritura a mano

Con los navegadores de Playwright instalados, ejecuta `npm run test:ink` para compilar y verificar la aplicación en una vista previa local. Los casos incluyen la segunda aparición de una frase repetida, división y reunificación del texto, resaltado, borrado y deshacer, tamaño de letra, listas y cambios de orientación. Las pruebas usan notas sintéticas en perfiles aislados.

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
- `Shift+Tab` cicla Panorama → Contenido → Todo; en una lista o párrafo con sangría, quita un nivel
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

## Historial, papelera y respaldos

Abre **Más acciones de la nota → Historial y recuperación**. También puedes entrar por
**Ajustes → Papelera y respaldos** cuando no tengas una nota abierta.

- El historial guarda hasta 50 versiones locales por nota. Agrupa los guardados de escritura en ventanas de cinco minutos. Al restaurar una versión conserva la actual. La comparación señala líneas añadidas y eliminadas en el Markdown.
- La papelera muestra 30 días inicialmente. Puedes elegir 7, 30, 90, 365 días o todo. Es un filtro, sin borrado físico de los registros de sincronización. Recuperar una nota vuelve a crear su ruta si hace falta.
- El respaldo automático se comprueba al abrir la aplicación, al volver y cada minuto mientras esté visible. Se genera en un trabajador del navegador cada 24 horas por defecto. Puedes elegir 1, 6 o 24 horas y entre 3 y 30 copias locales por tipo. Se conservan siete por tipo inicialmente. Una pestaña cerrada no ejecuta tareas.
- El JSON incluye notas, registros eliminados, carpetas, colores, elementos fijados y palabras personales. No incluye credenciales, historial, atajos, ni preferencias del dispositivo. La suma SHA-256 detecta cambios accidentales. Solo importa archivos de confianza.
- Las copias y el historial comparten el almacenamiento local de la aplicación y se pierden al borrar sus datos. **Descarga un respaldo fuera del navegador.** Los archivos no están cifrados. En navegadores compatibles puedes autorizar una carpeta de exportación automática. El permiso puede caducar. La aplicación no borra archivos de esa carpeta.
- La restauración completa crea una copia de seguridad previa, comprueba si cambiaron notas o carpetas y actualiza ambas colecciones en una sola transacción. Las notas posteriores pasan a la papelera. Si usas Firebase, los cambios se sincronizan. Evita editar en otros dispositivos durante la restauración.
- Las versiones divergentes conocidas durante una sincronización quedan disponibles en el historial local del navegador que las detecta. No es un historial remoto ni una fusión automática de cambios.

La suite `e2e/recovery.mjs` usa perfiles temporales y notas ficticias. Prueba el historial, la papelera tras recargar,
la descarga e importación, los archivos inválidos y la copia automática. En Chromium comprueba además
la retención y el rechazo de una restauración ante una escritura concurrente.

## Robustez del editor y de la sincronización

La escritura continua inicia un intento de sincronización a los tres segundos como máximo mientras
la sesión esté inicializada y disponible. El guardado local mantiene sus propios tiempos. Al volver
de un inicio sin conexión se lee la nube antes de enviar cambios y se reactivan los listeners.
Un acuse de recibo antiguo no debe marcar como guardado un texto más reciente.

Si otro cliente cambia la nota mientras se edita una fórmula, el editor intenta ubicar de nuevo
la selección. Cuando los cambios se superponen, conserva el contenido remoto y deja el borrador
confirmado en **Historial y recuperación → Fórmula en conflicto**. La comparación y recuperación
de ese borrador se hacen en el navegador donde se escribió.

### Validación antes de publicar

- `npm run test:coverage` incluye los archivos de aplicación de `src`, incluso los que las pruebas
  unitarias no cargan. Excluye los propios tests, declaraciones de tipos y el esquema de pruebas.
  El informe de V8 no incluye las ejecuciones en navegador.
- `src/lib/editorSequences.test.ts` recorre 2.000 semillas de 12 pasos. Comprueba validez, posición del
  cursor, conservación del texto y las fórmulas, reimportación y deshacer/rehacer. Los fallos indican
  semilla y paso. Una prueba separada importa y vuelve a leer 2.500 documentos.
- `WRITING_ENGINES=chromium,firefox,webkit` con `npm run test:e2e` agrega los tres motores a las
  pruebas de escritura y recuperación. La prueba táctil usa perfiles Pixel 7 y iPhone 13,
  compara capturas de la fórmula antes y después de cancelar y recargar, y verifica la composición
  de texto en Chromium. No sustituye el teclado del sistema en un teléfono físico.
- La prueba de duración mide memoria JavaScript retenida después de cuatro recolecciones de basura.
  Los límites de 96 MiB de crecimiento, 500 ms en el percentil 95 y 4 o 12 segundos por ráfaga
  detectan bloqueos graves. No son objetivos de latencia ni una garantía de ausencia de fugas.
- Para `npm run test:sync`, instala Java 17 y Chromium de Playwright. Define `FIRESTORE_JAR` con la ruta al
  [emulador oficial 1.19.8](https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar)
  y opcionalmente `JAVA_BIN` con la ruta al ejecutable. El script verifica el archivo, crea un servidor
  local con las reglas del repositorio y dos perfiles aislados de Chrome. Solo el servidor de pruebas
  sustituye el inicio de sesión por una identidad ficticia. El SDK, la interfaz y la persistencia
  ejecutan sincronización bidireccional, desconexión, reconexión, conflictos y recarga sin acceder
  al proyecto de Firebase de producción.

## Motor de edición

- En un párrafo, título o elemento de lista de una línea, el editor comprueba la posición del bloque y reutiliza el texto anterior y posterior. Si cambia la estructura o hay dudas sobre los límites, vuelve a generar el Markdown completo. El buscador y la barra lateral reciben los cambios al pausar la escritura o antes de otra acción.
- Los identificadores de bloques y fórmulas se guardan en `blockIds`, junto al cuerpo de la nota y sus versiones locales. Permiten seguir la selección y los pliegues al mover bloques repetidos y reconstruir párrafos vacíos. El Markdown exportado queda limpio. Al importar texto sin esos datos se asignan identificadores nuevos. En la nube se omiten los identificadores cuando el conjunto del cuerpo y los identificadores alcanza 900 000 bytes.
- `editorCommands.ts` agrupa comandos de listas, tareas, pliegues y fórmulas. La navegación, las preferencias, las carpetas, la persistencia y la sincronización se gestionan fuera de los componentes de presentación.
- Las pruebas comparan el guardado incremental con la conversión completa en 2.000 secuencias reproducibles. En navegador, `e2e/identity.mjs` comprueba movimientos, deshacer y rehacer, pliegues y recarga inmediata.
