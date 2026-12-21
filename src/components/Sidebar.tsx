import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Folder, Note, SyncStatus, Theme } from '../types';
import { folderNoteCount, notesInFolder } from '../lib/folders';
import {
  canCreateSubsection,
  childSections,
  liveFolderPaths,
  sectionColor,
  sectionLabel,
  subsectionLabel,
  topLevelSections,
} from '../lib/folderUi';
import { normalizeFolder } from '../lib/paths';
import {
  IconCapture,
  IconFolderPlus,
  IconMoon,
  IconMore,
  IconPanel,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSun,
  IconSync,
  IconTodos,
} from './Icons';

export interface SidebarProps {
  notes: Note[];
  listedNotes: Note[];
  folders: Folder[];
  visibleNotes: Note[];
  currentId: string | null;
  selectedFolder: string;
  query: string;
  tag: string | null;
  tags: string[];
  todoCount: number;
  theme: Theme;
  collapsed: boolean;
  collapsedFolders: string[];
  syncStatus: SyncStatus;
  syncMessage: string;
  onQuery: (value: string) => void;
  onTag: (tag: string | null) => void;
  onOpenNote: (note: Note) => void;
  onSelectFolder: (folder: string) => void;
  onCreateNote: (folder?: string) => void;
  onCreateFolder: (parent?: string) => void;
  onRenameFolder: (path: string) => void;
  onDeleteFolder: (path: string) => void;
  onMoveNote: (note: Note, folder: string) => void;
  onToggleFolder: (path: string) => void;
  onToggleCollapsed: () => void;
  onCloseDrawer?: () => void;
  onCapture: () => void;
  onSearch: () => void;
  onTodos: () => void;
  onTheme: () => void;
  onSettings: () => void;
  onSync: () => void;
}

export function Sidebar(props: SidebarProps) {
  if (props.collapsed) return <SidebarRail {...props} />;
  return <SidebarExpanded {...props} />;
}

function SidebarRail(props: SidebarProps) {
  return (
    <aside className="sidebar rail" aria-label="Barra lateral">
      <button className="rail-btn" title="Expandir barra lateral" aria-label="Expandir barra lateral" onClick={props.onToggleCollapsed}>
        <IconPanel />
      </button>
      <button className="rail-btn" title="Nueva nota" aria-label="Nueva nota" onClick={() => props.onCreateNote(props.selectedFolder)}>
        <IconPlus />
      </button>
      <button className="rail-btn" title="Buscar" aria-label="Buscar" onClick={props.onSearch}>
        <IconSearch />
      </button>
      <button className="rail-btn" title="Captura rápida" aria-label="Captura rápida" onClick={props.onCapture}>
        <IconCapture />
      </button>
      <button className="rail-btn" title="Pendientes" aria-label="Pendientes" onClick={props.onTodos}>
        <IconTodos />
        {props.todoCount > 0 && <span className="rail-dot">{props.todoCount > 9 ? '9+' : props.todoCount}</span>}
      </button>
      <div className="rail-spacer" />
      <button className="rail-btn" title={props.theme === 'light' ? 'Oscuro' : 'Claro'} aria-label={props.theme === 'light' ? 'Oscuro' : 'Claro'} onClick={props.onTheme}>
        {props.theme === 'light' ? <IconMoon /> : <IconSun />}
      </button>
      <button className="rail-btn" title="Ajustes" aria-label="Ajustes" onClick={props.onSettings}>
        <IconSettings />
      </button>
    </aside>
  );
}

function SidebarExpanded(props: SidebarProps) {
  const filtering = Boolean(props.query.trim() || props.tag);
  const folderPaths = liveFolderPaths(props.folders);
  const selected = normalizeFolder(props.selectedFolder);
  const pageNotes = filtering ? props.visibleNotes : notesInFolder(props.listedNotes, selected);
  const sections = topLevelSections(props.folders);

  return (
    <aside className="sidebar" aria-label="Barra lateral">
      <div className="brand">
        <h1>Notas</h1>
        <div className="brand-actions">
          <button className="icon-btn quiet" title={props.theme === 'light' ? 'Oscuro' : 'Claro'} onClick={props.onTheme}>
            {props.theme === 'light' ? <IconMoon size={16} /> : <IconSun size={16} />}
          </button>
          <button className="icon-btn quiet desktop-only" title="Contraer barra lateral" aria-label="Contraer barra lateral" onClick={props.onToggleCollapsed}>
            <IconPanel size={16} />
          </button>
          {props.onCloseDrawer && (
            <button className="text-btn mobile-only" onClick={props.onCloseDrawer}>Cerrar</button>
          )}
        </div>
      </div>

      <div className="search-wrap">
        <IconSearch size={15} />
        <input
          className="search"
          placeholder="Buscar"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
        />
      </div>

      <div className="action-stack">
        <button className="pill" onClick={props.onTodos}>
          Pendientes {props.todoCount ? `(${props.todoCount})` : ''}
        </button>
        <button className="pill" onClick={() => props.onCreateNote(selected)}>Nueva nota</button>
        <button className="pill" onClick={props.onCapture}>Captura rápida</button>
      </div>

      {props.tags.length > 0 && (
        <div className="tag-row">
          {props.tags.map((item) => (
            <button key={item} className={`pill ${props.tag === item ? 'active' : ''}`} onClick={() => props.onTag(props.tag === item ? null : item)}>
              #{item}
            </button>
          ))}
        </div>
      )}

      {!filtering && (
        <div className="section-pane">
          <div className="folder-toolbar">
            <span className="muted">Secciones</span>
            <button className="text-btn folder-add" onClick={() => props.onCreateFolder()} title="Nueva sección">
              <IconFolderPlus size={15} />
              Sección
            </button>
          </div>
          <SectionRow
            path=""
            label="Sin sección"
            count={notesInFolder(props.notes.filter((note) => !note.deleted), '').length}
            selected={selected === ''}
            onSelect={() => props.onSelectFolder('')}
            onCreateNote={() => props.onCreateNote('')}
            onMoveNote={(note) => props.onMoveNote(note, '')}
            notes={props.notes}
          />
          {sections.map((section) => (
            <div key={section.path} className="section-group">
              <SectionRow
                path={section.path}
                label={section.path}
                count={folderNoteCount(props.notes, section.path)}
                selected={selected === section.path}
                onSelect={() => props.onSelectFolder(section.path)}
                onCreateNote={() => props.onCreateNote(section.path)}
                onCreateSubsection={canCreateSubsection(section.path) ? () => props.onCreateFolder(section.path) : undefined}
                onRename={() => props.onRenameFolder(section.path)}
                onDelete={() => props.onDeleteFolder(section.path)}
                onMoveNote={(note) => props.onMoveNote(note, section.path)}
                notes={props.notes}
              />
              {childSections(props.folders, section.path).map((child) => (
                <SectionRow
                  key={child.path}
                  path={child.path}
                  label={subsectionLabel(child.path, section.path)}
                  count={folderNoteCount(props.notes, child.path)}
                  selected={selected === child.path}
                  subsection
                  onSelect={() => props.onSelectFolder(child.path)}
                  onCreateNote={() => props.onCreateNote(child.path)}
                  onRename={() => props.onRenameFolder(child.path)}
                  onDelete={() => props.onDeleteFolder(child.path)}
                  onMoveNote={(note) => props.onMoveNote(note, child.path)}
                  notes={props.notes}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      <div
        className="note-list"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData('text/note-id');
          const note = props.notes.find((item) => item.id === id);
          if (note) props.onMoveNote(note, filtering ? '' : selected);
        }}
      >
        <div className="pages-toolbar">
          <span className="muted">{filtering ? 'Resultados' : `Notas · ${sectionLabel(selected)}`}</span>
          {!filtering && (
            <button className="text-btn folder-add" onClick={() => props.onCreateNote(selected)} title="Nueva nota en esta sección">
              <IconPlus size={14} />
              Nota
            </button>
          )}
        </div>
        {pageNotes.length === 0 && (
          <p className="muted empty-pages">{filtering ? 'Sin resultados' : 'No hay notas en esta sección.'}</p>
        )}
        {pageNotes.map((note) => (
          <NoteRow
            key={note.id}
            note={note}
            active={props.currentId === note.id}
            folders={folderPaths}
            showFolder={filtering}
            accent={sectionColor(note.folder)}
            onOpen={() => props.onOpenNote(note)}
            onMove={(folder) => props.onMoveNote(note, folder)}
          />
        ))}
      </div>

      <div className="nav-row sidebar-foot">
        <button className="text-btn" onClick={props.onSettings}>Ajustes</button>
        <button className="text-btn" onClick={props.onSync}>
          <IconSync size={14} /> Sincronizar
        </button>
        <span className="sync-status">{syncLabel(props.syncStatus, props.syncMessage)}</span>
      </div>
    </aside>
  );
}

function SectionRow(props: {
  path: string;
  label: string;
  count: number;
  selected: boolean;
  subsection?: boolean;
  notes: Note[];
  onSelect: () => void;
  onCreateNote: () => void;
  onCreateSubsection?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onMoveNote: (note: Note) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const color = sectionColor(props.path);
  return (
    <div
      className={`section-row ${props.selected ? 'selected' : ''} ${props.subsection ? 'subsection' : ''}`}
      style={{ ['--section' as string]: color }}
      onDragOver={(e) => {
        e.preventDefault();
        e.currentTarget.classList.add('drop-target');
      }}
      onDragLeave={(e) => e.currentTarget.classList.remove('drop-target')}
      onDrop={(e) => {
        e.preventDefault();
        e.currentTarget.classList.remove('drop-target');
        const id = e.dataTransfer.getData('text/note-id');
        const note = props.notes.find((item) => item.id === id);
        if (note) props.onMoveNote(note);
      }}
    >
      <button className="section-toggle" onClick={props.onSelect}>
        <span className="section-dot" />
        <strong>{props.label}</strong>
        <span className="folder-count">{props.count}</span>
      </button>
      <div className="folder-actions">
        <button className="icon-btn quiet" title="Nueva nota en esta sección" onClick={props.onCreateNote}>
          <IconPlus size={14} />
        </button>
        {(props.onRename || props.onDelete || props.onCreateSubsection) && (
          <button className="icon-btn quiet" title="Más acciones" onClick={() => setMenuOpen((open) => !open)}>
            <IconMore size={14} />
          </button>
        )}
      </div>
      {menuOpen && (
        <RowMenu onClose={() => setMenuOpen(false)}>
          {props.onCreateSubsection && (
            <button onClick={() => { setMenuOpen(false); props.onCreateSubsection?.(); }}>Nueva subsección</button>
          )}
          {props.onRename && <button onClick={() => { setMenuOpen(false); props.onRename?.(); }}>Renombrar</button>}
          {props.onDelete && <button onClick={() => { setMenuOpen(false); props.onDelete?.(); }}>Eliminar sección</button>}
        </RowMenu>
      )}
    </div>
  );
}

function NoteRow(props: {
  note: Note;
  active: boolean;
  folders: string[];
  showFolder?: boolean;
  accent: string;
  onOpen: () => void;
  onMove: (folder: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={`note-item-wrap ${props.active ? 'active' : ''}`}
      style={{ ['--section' as string]: props.accent }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/note-id', props.note.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <button className={`note-item ${props.active ? 'active' : ''}`} onClick={props.onOpen}>
        <strong>{props.note.title}</strong>
        <span>
          {props.showFolder ? `${sectionLabel(props.note.folder)} · ` : ''}
          {new Date(props.note.updated).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
      </button>
      <button className="icon-btn quiet note-more" title="Mover nota" onClick={() => setMenuOpen((open) => !open)}>
        <IconMore size={14} />
      </button>
      {menuOpen && (
        <RowMenu onClose={() => setMenuOpen(false)}>
          <span className="muted">Mover a…</span>
          <button onClick={() => { setMenuOpen(false); props.onMove(''); }}>Sin sección</button>
          {props.folders.map((folder) => (
            <button key={folder} onClick={() => { setMenuOpen(false); props.onMove(folder); }}>
              {folder}
            </button>
          ))}
        </RowMenu>
      )}
    </div>
  );
}

function RowMenu(props: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  useEffect(() => {
    const menu = ref.current;
    const anchor = menu?.parentElement;
    if (!menu || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.max(168, menu.offsetWidth);
    const height = menu.offsetHeight;
    const left = Math.min(rect.right - width, window.innerWidth - width - 8);
    const below = rect.bottom + 4;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : below;
    setStyle({ position: 'fixed', top, left: Math.max(8, left), zIndex: 30 });
    const onPointer = (e: MouseEvent) => {
      if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) props.onClose();
    };
    window.addEventListener('mousedown', onPointer);
    return () => window.removeEventListener('mousedown', onPointer);
  }, [props.onClose]);

  return (
    <div ref={ref} className="row-menu" style={style}>
      {props.children}
    </div>
  );
}

function syncLabel(status: SyncStatus, message: string) {
  if (message) return message;
  if (status === 'ok') return 'Al día';
  if (status === 'offline') return 'Sin conexión';
  return '';
}
