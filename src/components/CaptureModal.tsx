import { useEffect, useRef, useState } from 'react';
import { isBlankCapture } from '../lib/capture';

export function CaptureModal(props: {
  onClose: () => void;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const canSave = !isBlankCapture(text);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const save = () => {
    if (!canSave) return;
    props.onSave(text);
  };

  return (
    <div className="overlay" onClick={props.onClose}>
      <div
        className="modal capture-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="capture-title">Captura rápida</h3>
        <p className="hint">Anota algo sin salir de lo que estás haciendo. Se guarda en Sin sección.</p>
        <textarea
          ref={inputRef}
          className="field capture-input"
          autoFocus
          rows={6}
          placeholder="Escribe una nota rápida…"
          aria-label="Captura rápida"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              props.onClose();
              return;
            }
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              save();
            }
          }}
        />
        <div className="modal-actions">
          <button type="button" className="text-btn" onClick={props.onClose}>Cancelar</button>
          <button type="button" className="primary" disabled={!canSave} onClick={save}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
