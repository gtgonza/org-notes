import type { SearchProps } from './NoteSearch';
import type { BodyEdit } from '../lib/editorBuffer';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GlobalFold, Note, Theme } from '../types';
import { foldStatusLabel } from '../lib/fold';
import { SectionPicker } from './SectionPicker';
import type { InkProps } from './InkPad';
import { LiveEditor } from './LiveEditor';
import { FontSizeControl } from './FontSizeControl';
import { SpellcheckPanel } from './SpellcheckPanel';
import { TutorialModal } from './TutorialModal';
import { IconChevron, IconMenu, IconMore } from './Icons';

export function NoteView(props: SearchProps & {
  note: Note;
  notes: Note[];
  folders: string[];
  sectionColors: Record<string, string>;
  dictionary: string[];
  onAddDictionaryWord: (word: string) => void;
  theme: Theme;
  editorFontSize: number;
  folded: number[];
  onRemapFolds: (lines:number[])=>void;
  globalFold: GlobalFold;
  backlinks: { fromId: string; fromTitle: string; snippet: string }[];
  onTheme: (theme: Theme) => void;
  onEditorFontSize: (size: number) => void;
  onGoToSection: (folder: string) => void;
  onBack: () => void;
  onMenu: () => void;
  onInk: InkProps['onInk'];
  onBody: (body: string | BodyEdit) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
  onOpenBacklink: (id: string) => void;
  onRecovery: () => void;
  onFormulaConflict: (body:string)=>void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const { note } = props;
  const [pen,setPen]=useState<HTMLSpanElement|null>(null);
  const [toolbar,setToolbar]=useState<HTMLDivElement|null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [spellcheckOpen, setSpellcheckOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeSpellcheck = useCallback(() => setSpellcheckOpen(false), []);

  useEffect(() => {
    setMenuOpen(false);
    setSpellcheckOpen(false);
    setTutorialOpen(false);
  }, [note.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="topbar">
        <div className="topbar-copy">
          <div className="note-heading-row">
            <button className="icon-btn quiet mobile-only" onClick={props.onBack} aria-label="Volver a notas" title="Notas">
              <IconChevron size={20} className="back-chevron" />
            </button>
            <button className="icon-btn quiet mobile-only" onClick={props.onMenu} aria-label="Abrir barra lateral" title="Barra lateral">
              <IconMenu size={20} />
            </button>
            <h2 title={note.title}>{note.title || 'Sin título'}</h2>
          </div>
          <SectionPicker
            variant="breadcrumb"
            value={note.folder}
            folders={props.folders}
            sectionColors={props.sectionColors}
            ariaLabel="Ir a sección"
            title="Ir a sección"
            onChange={props.onGoToSection}
          />
        </div>
        <div className="toolbar">
          <span ref={setPen} style={{display:"contents"}} />
          <div ref={setToolbar} className="search-tools" />
          <button className="text-btn" onClick={props.onCycleFold} title={props.globalFold === 'all' && props.folded.length === 0 ? 'Contraer todo' : 'Cambiar plegado'}>
            {foldStatusLabel(props.globalFold, props.folded.length)}
          </button>
          <div className="header-menu" ref={menuRef}>
            <button
              className="icon-btn quiet"
              aria-label="Más acciones de la nota"
              title="Más acciones"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <IconMore size={19} />
            </button>
            {menuOpen && (
              <div className="row-menu header-menu-pop" style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0 }}>
                <div className="menu-font-size" onMouseDown={(event) => event.preventDefault()}>
                  <FontSizeControl compact value={props.editorFontSize} onChange={props.onEditorFontSize} />
                </div>
                <button onClick={() => { setMenuOpen(false); setTutorialOpen(true); }}>Tutorial</button>
                <button onClick={() => { setMenuOpen(false); setSpellcheckOpen(true); }}>Ortografía</button>
                <button onClick={() => { setMenuOpen(false); props.onRecovery(); }}>Historial y recuperación</button>
                <button onClick={() => { setMenuOpen(false); props.onExport(); }}>Exportar</button>
                <button className="mobile-only" onClick={() => { setMenuOpen(false); props.onTheme(props.theme === 'light' ? 'dark' : 'light'); }}>
                  {props.theme === 'light' ? 'Oscuro' : 'Claro'}
                </button>
                <button className="danger-item" onClick={() => { setMenuOpen(false); props.onDelete(); }}>Eliminar</button>
              </div>
            )}
            <SpellcheckPanel
              key={note.id}
              body={note.body}
              dictionary={props.dictionary}
              onBody={props.onBody}
              onAddDictionaryWord={props.onAddDictionaryWord}
              open={spellcheckOpen}
              onClose={closeSpellcheck}
            />
          </div>
        </div>
      </header>
      <div className="workspace">
        <section className="pane">
          <LiveEditor
            toolbar={toolbar}
            pen={pen} note={note} onInk={props.onInk}
            searchClose={props.searchClose}
            searchText={props.searchText}
            searchRequest={props.searchRequest}
            onClearSearch={props.onClearSearch}
            onRevealSearch={props.onRevealSearch}
            key={note.id}
            noteId={note.id}
            dateKey={JSON.stringify([note.id,note.created])}
            body={note.body}
            blockIds={note.blockIds}
            onFormulaConflict={props.onFormulaConflict}
            notes={props.notes}
            sectionColors={props.sectionColors}
            folded={props.folded}
            onRemapFolds={props.onRemapFolds}
            globalFold={props.globalFold}
            onBody={props.onBody}
            onToggleFold={props.onToggleFold}
            onCycleFold={props.onCycleFold}
            onWiki={props.onWiki}
            onTag={props.onTag}
          />
          <Backlinks items={props.backlinks} onOpen={props.onOpenBacklink} />
        </section>
      </div>
      {tutorialOpen && <TutorialModal onClose={() => setTutorialOpen(false)} />}
    </>
  );
}

function Backlinks(props: { items: { fromId: string; fromTitle: string; snippet: string }[]; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  if (!props.items.length) return null;
  return (
    <section className="backlinks">
      <button className="backlinks-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <IconChevron size={16} className={`section-chevron ${open ? 'open' : 'closed'}`} />
        <h3>Enlaces entrantes · {props.items.length}</h3>
      </button>
      {open && props.items.map((item) => (
        <button key={item.fromId} className="backlink" onClick={() => props.onOpen(item.fromId)}>
          <strong>{item.fromTitle}</strong>
          <span>{item.snippet}</span>
        </button>
      ))}
    </section>
  );
}
