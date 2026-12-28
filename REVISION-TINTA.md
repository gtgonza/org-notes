# Revisión de anotaciones sobre texto

Se comparó la versión 0ebcf93 de Org Notes con la compilación f83bc72, usando perfiles aislados y notas sintéticas. Las pruebas miden la posición visible de la tinta respecto de los caracteres, incluso después de recargar. Para repetirlas con una compilación local, ejecuta `npm run test:ink` con los navegadores de Playwright instalados.

| Prueba | Problema observado en 0ebcf93 | Comportamiento verificado en la compilación corregida |
| --- | --- | --- |
| WebKit, pantalla de iPad | Un trazo de 263 px permanecía en una línea aunque la frase se dividiera en dos. Al trazar de derecha a izquierda podía salirse de la pantalla. | El lápiz y el resaltador cubren cada línea en ambos sentidos. La marca vuelve a ser una sola cuando la frase cabe completa. |
| Chrome, lápiz simulado | Al borrar la segunda aparición de una frase repetida quedaba una raya suelta. Al deshacer se desplazaba unos 158 px. | Solo se marca la segunda aparición. Al borrarla desaparece la marca y al deshacer regresa a su posición. |
| Firefox, texto y listas | Al aumentar seis pasos la letra, el texto pasó de 177 a 239 px de ancho y la marca se quedó en 178 px. | La marca se ajusta al texto. Se mantienen las anotaciones al separar o unir párrafos y al cambiar la sangría. |

## Casos para repetir en un iPad físico

1. Escribe dos veces «el precio de equilibrio» en un párrafo. Subraya solo la segunda aparición con el Apple Pencil.
2. Agrega palabras antes hasta que la segunda aparición quede repartida entre dos líneas. Comprueba que la primera siga limpia y que no aparezca una diagonal.
3. Gira el iPad, cambia el tamaño de letra, cierra la nota y vuelve a abrirla.
4. Borra una parte del trazo con el borrador. Debe desaparecer el trazo completo. Deshaz la acción.
5. Prueba también un círculo y un apunte al margen. Deben conservar su forma.

## Alcance y mejoras posibles

La detección automática se aplica a trazos nuevos aproximadamente horizontales. Un trazo antiguo no contiene ambos extremos de la frase y conserva su anclaje anterior. Los círculos y dibujos libres no se dividen en líneas. Markdown exporta las marcas como ilustraciones, sin reproducir la disposición interactiva del editor.

Para una siguiente revisión, conviene evaluar la escritura muy inclinada, el rechazo de la palma y la latencia con un Apple Pencil real. Si se detectan marcas ambiguas, una opción sería permitir al usuario seleccionar explícitamente las palabras de destino o fijar un trazo como dibujo libre.
