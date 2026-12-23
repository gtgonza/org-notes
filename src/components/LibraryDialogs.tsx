import { useState } from 'react';
import type { Folder, Note } from '../types';
import { switcherItems, type SwitcherItem } from '../lib/switcher';
import { sectionColor, sectionLabel } from '../lib/folderUi';

export function SwitcherModal(props: {
  notes: Note[];
  folders: Folder[];
  sectionColors: Record<string, string>;
  onClose: () => void;
  onPick: (item: SwitcherItem) => void;
}) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const items = switcherItems(props.notes, props.folders, q);
  const active = Math.min(index, Math.max(0, items.length - 1));

  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal palette" onClick={(e) => e.stopPropagation()}>
        <input
          className="search"
          autoFocus
          placeholder="Buscar notas, secciones o saltar…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((value) => (items.length ? (value + 1) % items.length : 0));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((value) => (items.length ? (value - 1 + items.length) % items.length : 0));
            } else if (e.key === 'Enter' && items[active]) {
              e.preventDefault();
              props.onPick(items[active]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              props.onClose();
            }
          }}
          aria-label="Buscar"
        />
        <div className="suggest">
          {items.length === 0 && <p className="muted empty-pages">No hay resultados.</p>}
          {items.map((item, itemIndex) => (
            <button
              key={`${item.kind}-${item.kind === 'note' ? item.id : item.kind === 'section' ? item.path : item.title}`}
              className={itemIndex === active ? 'active' : ''}
              onMouseEnter={() => setIndex(itemIndex)}
              onClick={() => props.onPick(item)}
            >
              <span className="suggest-hit">
                <strong>{item.kind === 'note' ? item.title : item.title}</strong>
                {item.kind === 'note' ? (
                  <span className="section-chip compact" style={{ ['--section' as string]: sectionColor(item.folder, props.sectionColors) }}>
                    <span className="section-dot" />
                    {sectionLabel(item.folder)}
                  </span>
                ) : (
                  <span>{item.kind === 'section' ? 'Sección' : item.kind === 'create' || item.kind === 'capture' ? 'Nueva' : 'Ir'}</span>
                )}
              </span>
              {item.kind === 'note' && item.snippet ? <span className="switcher-snippet">{item.snippet}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function FolderModal(props: {
  mode: 'create' | 'rename';
  initial: string;
  parent?: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(props.initial);
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>{props.mode === 'rename' ? 'Renombrar sección' : 'Nueva sección'}</h3>
        {props.parent ? <p className="hint">Subsección de {props.parent}</p> : null}
        <input
          className="field"
          autoFocus
          placeholder="Trabajo, Estudio, Personal…"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) props.onSave(name.trim());
          }}
        />
        <div className="modal-actions">
          <button className="text-btn" onClick={props.onClose}>Cancelar</button>
          <button className="primary" onClick={() => name.trim() && props.onSave(name.trim())}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
