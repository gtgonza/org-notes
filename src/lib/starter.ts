import type { Folder, Note } from '../types';

function note(partial: Omit<Note, 'deleted' | 'dirty' | 'githubSha' | 'lastSyncedBody' | 'lastSyncedTitle' | 'lastSyncedUpdated' | 'lastSyncedPath' | 'folder'> & { folder?: string }): Note {
  return {
    ...partial,
    folder: partial.folder ?? '',
    deleted: false,
    dirty: false,
    githubSha: null,
    lastSyncedBody: null,
    lastSyncedTitle: null,
    lastSyncedUpdated: null,
    lastSyncedPath: null,
  };
}

export function starterFolders(now = new Date().toISOString()): Folder[] {
  return [
    {
      path: 'Estudio',
      created: now,
      updated: now,
      deleted: false,
      dirty: false,
      githubSha: null,
    },
  ];
}

export function starterNotes(now = new Date().toISOString()): Note[] {
  return [
    note({
      id: 'guia-rapida',
      slug: 'guia-rapida',
      title: 'Guía rápida',
      created: now,
      updated: now,
      body: `# Guía rápida

Bienvenido a **Notas**. Es un cuaderno local, calmado y pensado para el teclado.

# Atajos

- \`Cmd/Ctrl+K\` buscar, saltar o crear una nota
- \`Cmd/Ctrl+P\` buscar o saltar a una nota
- \`Cmd/Ctrl+\\\` contraer o expandir la barra lateral
- \`Cmd/Ctrl+B\` negrita y \`Cmd/Ctrl+I\` cursiva
- \`Cmd/Ctrl+Enter\` marca TODO / DONE o una casilla
- \`Tab\` en un encabezado pliega o despliega su sección
- \`Shift+Tab\` cicla Panorama → Contenido → Todo

# Plegado

Los encabezados Markdown (\`#\`, \`##\`, \`###\`) se pliegan como en Org-mode. Pulsa el chevron o \`Tab\` sobre la línea del encabezado.

# Enlaces y etiquetas

Escribe \`[[\` para enlazar otra nota. Si no existe, se crea al abrir el enlace.

Las #etiquetas se encuentran desde Buscar. Prueba #guia o #ejemplo.

# Secciones

Agrupa notas en secciones como Estudio o Trabajo. Elige una sección para ver sus páginas. Las notas sueltas quedan en Sin sección. Puedes plegar secciones, destacarlas y darles un color.

# Empieza por aquí

- **Nueva nota** abre un borrador; si no escribes nada, se descarta al salir
- **Captura rápida** abre un recuadro para anotar algo y lo guarda en Sin sección
- [[Mínimos cuadrados]] para ver ecuaciones y un enlace de vuelta
`,
    }),
    note({
      id: 'minimos-cuadrados',
      slug: 'minimos-cuadrados',
      title: 'Mínimos cuadrados',
      folder: 'Estudio',
      created: now,
      updated: now,
      body: `# Mínimos cuadrados

Nota de ejemplo para econometría. Relacionada con [[Guía rápida]]. #ejemplo #econometria

## El estimador OLS

En el modelo lineal $y = X\\beta + \\varepsilon$, el estimador de mínimos cuadrados ordinarios es

$$
\\hat{\\beta}_{OLS} = (X'X)^{-1} X'y
$$

si $X'X$ es invertible.

## TODO Repasar supuestos de Gauss-Markov #estudio @2026-12-23

- [ ] Linealidad en parámetros
- [ ] Exogeneidad estricta
- [x] Muestra aleatoria

## Intuición

Minimizar la suma de residuos al cuadrado $\\sum_i (y_i - x_i'\\beta)^2$ equivale a proyectar $y$ sobre el espacio columna de $X$.
`,
    }),
  ];
}
