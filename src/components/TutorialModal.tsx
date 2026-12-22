import { useEffect } from 'react';
import { IconClose } from './Icons';

export function TutorialModal(props: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') props.onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.onClose]);

  return (
    <div className="overlay tutorial-overlay" onClick={props.onClose}>
      <div
        className="modal tutorial-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutorial-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="tutorial-head">
          <h3 id="tutorial-title">Guía rápida</h3>
          <button type="button" className="icon-btn quiet" aria-label="Cerrar tutorial" onClick={props.onClose}>
            <IconClose size={16} />
          </button>
        </div>
        <p className="tutorial-lead">Todo lo que puedes hacer en una nota, de un vistazo.</p>

        <section className="tutorial-section">
          <h4>Formato y estructura</h4>
          <ul>
            <li><code>#</code>, <code>##</code>, <code>###</code> para títulos.</li>
            <li><code>**negrita**</code> (<kbd>Cmd/Ctrl + B</kbd>), <code>*cursiva*</code> (<kbd>Cmd/Ctrl + I</kbd>), <code>`código`</code>.</li>
          </ul>
        </section>

        <section className="tutorial-section">
          <h4>Listas y subindentación</h4>
          <ul>
            <li><code>- </code> viñetas, <code>1. </code> numeradas, <code>- [ ] </code> tareas.</li>
            <li><kbd>Tab</kbd> para subindentar; <kbd>Shift + Tab</kbd>, <kbd>Backspace</kbd> o <kbd>Enter</kbd> en un ítem vacío para volver al nivel anterior.</li>
            <li>Clic en <code>&gt;</code> para plegar o abrir secciones y sub-listas.</li>
          </ul>
        </section>

        <section className="tutorial-section">
          <h4>Enlaces, etiquetas y fechas</h4>
          <ul>
            <li><code>[[</code> para enlazar notas con autocompletado.</li>
            <li><code>#etiqueta</code> para organizar y buscar en Buscar.</li>
            <li><code>@</code> para poner fecha de vencimiento (<code>@2026-12-25</code>, <code>@hoy</code>, <code>@mañana</code>) conectada a <strong>Pendientes</strong> y <strong>Calendario</strong>.</li>
          </ul>
        </section>

        <section className="tutorial-section">
          <h4>Ecuaciones LaTeX</h4>
          <ul>
            <li><code>$fórmula$</code> en línea y <code>$$fórmula$$</code> en un párrafo propio para crear un bloque.</li>
            <li>Haz clic en una fórmula para editarla. <kbd>Enter</kbd> confirma, <kbd>Esc</kbd> cancela y <kbd>Shift + Enter</kbd> agrega una línea en un bloque.</li>
            <li>Los montos como <code>US$ 1.800</code> no se rompen.</li>
          </ul>
        </section>

        <section className="tutorial-section">
          <h4>Atajos útiles</h4>
          <ul>
            <li><kbd>Cmd/Ctrl + K</kbd> buscador rápido de notas.</li>
            <li><strong>Nueva nota</strong> abre un borrador en el editor. Si no lo editas, se descarta al salir.</li>
            <li><strong>Captura rápida</strong> abre un recuadro para anotar algo sin salir de la nota actual y lo guarda en Sin sección.</li>
            <li><kbd>Cmd/Ctrl + Enter</kbd> marcar o desmarcar un pendiente.</li>
            <li><strong>Ortografía</strong> (con <strong>Agregar al diccionario</strong>) y <strong>Tamaño de texto</strong> están en el menú <code>...</code>.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
