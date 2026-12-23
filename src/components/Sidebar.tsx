import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Folder, Note, SyncStatus, Theme } from '../types';
import { folderNoteCount, notesInFolder } from '../lib/folders';
import {
  canCreateSubsection,
  childSections,
  folderDepth,
  liveFolderPaths,
  sectionColor,
  sectionLabel,
  topLevelSections,
} from '../lib/folderUi';
import { normalizeFolder } from '../lib/paths';
import { hasPinnedItems, SECTION_PALETTE, UNFILED_COLLAPSE_KEY } from '../lib/sidebarPrefs';
import {
  IconCapture,
  IconChevron,
  IconClose,
  IconCopy,
  IconDownload,
  IconFolderPlus,
  IconMoon,
  IconMore,
  IconMove,
  IconPanel,
  IconPlus,
  IconSearch,
  IconSettings,
  IconStar,
  IconSun,
  IconTodos,
  IconTrash,
} from './Icons';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

export interface SidebarProps {
  notes: Note[];
  listedNotes: Note[];
  folders: Folder[];
  visibleNotes: Note[];
  currentId: string | null;
  selectedFolder: string;
  query: string;
  tag: string | null;
  todoCount: number;
  theme: Theme;
  collapsed: boolean;
  collapsedFolders: string[];
  sectionColors: Record<string, string>;
  pinnedNotes: string[];
  pinnedFolders: string[];
  pinnedCollapsed: boolean;
  drawerOpen: boolean;
  syncStatus: SyncStatus;
  syncMessage: string;
  onQuery: (value: string) => void;
  onClearQuery: () => void;
  onOpenNote: (note: Note) => void;
  onSelectFolder: (folder: string) => void;
  onCreateNote: (folder?: string) => void;
  onCreateFolder: (parent?: string) => void;
  onRenameFolder: (path: string) => void;
  onDeleteFolder: (path: string) => void;
  onMoveNote: (note: Note, folder: string) => void;
  onDuplicateNote: (note: Note) => void;
  onExportNote: (note: Note) => void;
  onDeleteNote: (note: Note) => void;
  onTogglePinNote: (note: Note) => void;
  onTogglePinFolder: (path: string) => void;
  onSetSectionColor: (path: string, color: string | null) => void;
  onToggleFolder: (path: string) => void;
  onTogglePinnedCollapsed: () => void;
  onToggleCollapsed: () => void;
  onCloseDrawer: () => void;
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
      <button className="rail-btn" title={`Expandir barra lateral (${MOD}\\)`} aria-label="Expandir barra lateral" onClick={props.onToggleCollapsed}>
        <IconPanel size={19} />
      </button>
      <button className="rail-btn" title="Nueva nota" aria-label="Nueva nota" onClick={() => props.onCreateNote(props.selectedFolder)}>
        <IconPlus size={19} />
      </button>
      <button className="rail-btn" title={`Buscar (${MOD}K)`} aria-label="Buscar" onClick={props.onSearch}>
        <IconSearch size={19} />
      </button>
      <button className="rail-btn" title="Captura rápida" aria-label="Captura rápida" onClick={props.onCapture}>
        <IconCapture size={19} />
      </button>
      <button className="rail-btn" title="Pendientes" aria-label="Pendientes" onClick={props.onTodos}>
        <IconTodos size={19} />
        {props.todoCount > 0 && <span className="rail-dot">{props.todoCount > 9 ? '9+' : props.todoCount}</span>}
      </button>
      <div className="rail-spacer" />
      <div className="rail-rule" aria-hidden="true" />
      <button className="rail-btn" title={props.theme === 'light' ? 'Oscuro' : 'Claro'} aria-label={props.theme === 'light' ? 'Oscuro' : 'Claro'} onClick={props.onTheme}>
        {props.theme === 'light' ? <IconMoon size={19} /> : <IconSun size={19} />}
      </button>
      <button className="rail-btn" title="Ajustes" aria-label="Ajustes" onClick={props.onSettings}>
        <IconSettings size={19} />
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
  const unfiledCollapsed = props.collapsedFolders.includes(UNFILED_COLLAPSE_KEY);
  const selectedCollapsed = props.collapsedFolders.includes(selected);
  const showPages = filtering || !selectedCollapsed;
  const pinnedNoteItems = props.pinnedNotes
    .map((id) => props.notes.find((note) => note.id === id && !note.deleted))
    .filter((note): note is Note => Boolean(note));
  const pinnedFolderItems = props.pinnedFolders.filter((path) => folderPaths.includes(path) || path === '');
  const showPinned = hasPinnedItems(pinnedNoteItems.map((note) => note.id), pinnedFolderItems);

  return (
    <aside className="sidebar" aria-label="Barra lateral">
      <div className="brand">
        <h1>Notas</h1>
        <div className="brand-actions">
          <button className="icon-btn quiet" title={props.theme === 'light' ? 'Oscuro' : 'Claro'} onClick={props.onTheme}>
            {props.theme === 'light' ? <IconMoon size={19} /> : <IconSun size={19} />}
          </button>
          <button className="icon-btn quiet desktop-only" title={`Contraer barra lateral (${MOD}\\)`} aria-label="Contraer barra lateral" onClick={props.onToggleCollapsed}>
            <IconPanel size={19} />
          </button>
          {props.drawerOpen && (
            <button className="mobile-only drawer-close" onClick={props.onCloseDrawer} aria-label="Cerrar barra lateral" title="Cerrar">
              <IconClose size={19} />
            </button>
          )}
        </div>
      </div>

      <div className="search-wrap">
        <IconSearch size={19} />
        <input
          className="search"
          placeholder="Buscar notas…"
          aria-label="Buscar en todas las notas, encabezados, etiquetas y secciones"
          title="Buscar en notas, encabezados, etiquetas y secciones"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          onKeyDown={e=>{if(!props.currentId && e.key==='Escape') props.onClearQuery();}}
        />
        {props.query && <button className="clear-filter" aria-label="Limpiar búsqueda" onClick={props.onClearQuery}><IconClose size={16}/></button>}
      </div>

      <div className="action-stack">
        <button className="side-action" onClick={props.onTodos} title="Pendientes">
          <IconTodos size={19} />
          <span>Pendientes</span>
          {props.todoCount > 0 && <em>{props.todoCount}</em>}
        </button>
        <button className="side-action" onClick={() => props.onCreateNote(selected)} title="Nueva nota">
          <IconPlus size={19} />
          <span>Nueva nota</span>
        </button>
        <button className="side-action" onClick={props.onCapture} title="Captura rápida">
          <IconCapture size={19} />
          <span>Captura rápida</span>
        </button>
      </div>

      {showPinned && (
        <div className="pinned-pane">
          <button
            className="pinned-toggle"
            onClick={props.onTogglePinnedCollapsed}
            aria-expanded={!props.pinnedCollapsed}
          >
            <IconChevron size={16} className={`section-chevron ${props.pinnedCollapsed ? 'closed' : 'open'}`} />
            <span className="group-label">Destacadas</span>
          </button>
          {!props.pinnedCollapsed && (
            <div className="pinned-list">
              {pinnedFolderItems.map((path) => (
                <button
                  key={`folder-${path || 'sin-seccion'}`}
                  className="pinned-item"
                  style={{ ['--section' as string]: sectionColor(path, props.sectionColors) }}
                  onClick={() => props.onSelectFolder(path)}
                >
                  <span className="section-dot" />
                  <span>{sectionLabel(path)}</span>
                </button>
              ))}
              {pinnedNoteItems.map((note) => (
                <button
                  key={`note-${note.id}`}
                  className={`pinned-item ${props.currentId === note.id ? 'active' : ''}`}
                  onClick={() => props.onOpenNote(note)}
                >
                  <IconStar size={15} />
                  <span>{note.title || 'Sin título'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!filtering && (
        <div className="section-pane">
          <div className="folder-toolbar">
            <span className="group-label">Secciones</span>
            <button className="text-btn folder-add" onClick={() => props.onCreateFolder()} title="Nueva sección">
              <IconFolderPlus size={19} />
              Sección
            </button>
          </div>
          <SectionRow
            path=""
            label="Sin sección"
            count={notesInFolder(props.notes.filter((note) => !note.deleted), '').length}
            selected={selected === ''}
            collapsed={unfiledCollapsed}
            pinned={props.pinnedFolders.includes('')}
            color={sectionColor('', props.sectionColors)}
            onSelect={() => props.onSelectFolder('')}
            onToggle={() => props.onToggleFolder(UNFILED_COLLAPSE_KEY)}
            onCreateNote={() => props.onCreateNote('')}
            onTogglePin={() => props.onTogglePinFolder('')}
            onMoveNote={(note) => props.onMoveNote(note, '')}
            notes={props.notes}
          />
          {sections.map((section) => (
            <SectionBranch
              key={section.path}
              folder={section}
              folders={props.folders}
              notes={props.notes}
              selected={selected}
              collapsedFolders={props.collapsedFolders}
              sectionColors={props.sectionColors}
              pinnedFolders={props.pinnedFolders}
              onSelectFolder={props.onSelectFolder}
              onToggleFolder={props.onToggleFolder}
              onCreateNote={props.onCreateNote}
              onCreateFolder={props.onCreateFolder}
              onRenameFolder={props.onRenameFolder}
              onDeleteFolder={props.onDeleteFolder}
              onMoveNote={props.onMoveNote}
              onTogglePinFolder={props.onTogglePinFolder}
              onSetSectionColor={props.onSetSectionColor}
            />
          ))}
        </div>
      )}

      {!filtering && selectedCollapsed && (
        <p className="muted empty-pages">Esta sección está plegada.</p>
      )}

      {showPages && (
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
            <span className="group-label">{filtering ? 'Resultados' : sectionLabel(selected)}</span>
            {!filtering && (
              <button className="text-btn folder-add" onClick={() => props.onCreateNote(selected)} title="Nueva nota en esta sección">
                <IconPlus size={19} />
                Nota
              </button>
            )}
          </div>
          {pageNotes.length === 0 && (
            <p className="muted empty-pages">{filtering ? 'Sin resultados' : 'Aún no hay notas aquí.'}</p>
          )}
          {pageNotes.map((note) => (
            <NoteRow
              key={note.id}
              note={note}
              active={props.currentId === note.id}
              folders={folderPaths}
              showFolder={filtering}
              pinned={props.pinnedNotes.includes(note.id)}
              accent={sectionColor(note.folder, props.sectionColors)}
              onOpen={() => props.onOpenNote(note)}
              onMove={(folder) => props.onMoveNote(note, folder)}
              onDuplicate={() => props.onDuplicateNote(note)}
              onExport={() => props.onExportNote(note)}
              onDelete={() => props.onDeleteNote(note)}
              onTogglePin={() => props.onTogglePinNote(note)}
            />
          ))}
        </div>
      )}

      <div className="sidebar-foot">
        <button className="side-action" onClick={props.onSettings} title="Ajustes">
          <IconSettings size={19} />
          <span>Ajustes</span>
        </button>
        <button className="side-action" onClick={props.onSync} title="Sincronización en la nube">
          <span className={`sync-indicator ${props.syncStatus}`} aria-hidden="true" />
          <span>{syncLabel(props.syncStatus, props.syncMessage)}</span>
        </button>
      </div>
    </aside>
  );
}

function SectionBranch(props: {
  folder: Folder;
  folders: Folder[];
  notes: Note[];
  selected: string;
  collapsedFolders: string[];
  sectionColors: Record<string, string>;
  pinnedFolders: string[];
  onSelectFolder: (folder: string) => void;
  onToggleFolder: (path: string) => void;
  onCreateNote: (folder?: string) => void;
  onCreateFolder: (parent?: string) => void;
  onRenameFolder: (path: string) => void;
  onDeleteFolder: (path: string) => void;
  onMoveNote: (note: Note, folder: string) => void;
  onTogglePinFolder: (path: string) => void;
  onSetSectionColor: (path: string, color: string | null) => void;
}) {
  const children = childSections(props.folders, props.folder.path);
  const collapsed = props.collapsedFolders.includes(props.folder.path);
  const depth = folderDepth(props.folder.path);
  return (
    <div className="section-group">
      <SectionRow
        path={props.folder.path}
        label={props.folder.path.split('/').pop() ?? props.folder.path}
        count={folderNoteCount(props.notes, props.folder.path)}
        selected={props.selected === props.folder.path}
        subsection={depth > 1}
        depth={depth}
        collapsed={collapsed}
        pinned={props.pinnedFolders.includes(props.folder.path)}
        color={sectionColor(props.folder.path, props.sectionColors)}
        onSelect={() => props.onSelectFolder(props.folder.path)}
        onToggle={() => props.onToggleFolder(props.folder.path)}
        onCreateNote={() => props.onCreateNote(props.folder.path)}
        onCreateSubsection={canCreateSubsection(props.folder.path) ? () => props.onCreateFolder(props.folder.path) : undefined}
        onRename={() => props.onRenameFolder(props.folder.path)}
        onDelete={() => props.onDeleteFolder(props.folder.path)}
        onTogglePin={() => props.onTogglePinFolder(props.folder.path)}
        onSetColor={(color) => props.onSetSectionColor(props.folder.path, color)}
        onMoveNote={(note) => props.onMoveNote(note, props.folder.path)}
        notes={props.notes}
      />
      {!collapsed && children.map((child) => (
        <SectionBranch
          key={child.path}
          {...props}
          folder={child}
        />
      ))}
    </div>
  );
}

function SectionRow(props: {
  path: string;
  label: string;
  count: number;
  selected: boolean;
  subsection?: boolean;
  depth?: number;
  collapsed: boolean;
  pinned?: boolean;
  color: string;
  notes: Note[];
  onSelect: () => void;
  onToggle: () => void;
  onCreateNote: () => void;
  onCreateSubsection?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onTogglePin: () => void;
  onSetColor?: (color: string | null) => void;
  onMoveNote: (note: Note) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const indent = Math.max(0, (props.depth ?? 1) - 1);
  return (
    <div
      className={`section-row ${props.selected ? 'selected' : ''} ${props.subsection ? 'subsection' : ''}`}
      style={{ ['--section' as string]: props.color, marginLeft: indent ? `${indent * 0.7}rem` : undefined }}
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
      <button
        className="section-chevron-btn"
        title={props.collapsed ? 'Expandir' : 'Contraer'}
        aria-label={props.collapsed ? `Expandir ${props.label}` : `Contraer ${props.label}`}
        aria-expanded={!props.collapsed}
        onClick={props.onToggle}
      >
        <IconChevron size={16} className={`section-chevron ${props.collapsed ? 'closed' : 'open'}`} />
      </button>
      <button className="section-toggle" onClick={props.onSelect}>
        <span className="section-dot" />
        <strong>{props.label}</strong>
        {props.pinned && <IconStar size={15} />}
        <span className="folder-count">{props.count}</span>
      </button>
      <div className="folder-actions">
        <button className="icon-btn quiet" title="Nueva nota en esta sección" onClick={props.onCreateNote}>
          <IconPlus size={19} />
        </button>
        <button className="icon-btn quiet" title="Más acciones" onClick={() => setMenuOpen((open) => !open)}>
          <IconMore size={19} />
        </button>
      </div>
      {menuOpen && (
        <RowMenu onClose={() => setMenuOpen(false)}>
          <button onClick={() => { setMenuOpen(false); props.onTogglePin(); }}>
            <IconStar size={19} />
            {props.pinned ? 'Quitar de destacadas' : 'Destacar'}
          </button>
          {props.onSetColor && (
            <>
              <span className="menu-label">Color</span>
              <div className="color-row">
                {SECTION_PALETTE.map((item) => (
                  <button
                    key={item.id}
                    className={`color-swatch ${props.color === item.value ? 'active' : ''}`}
                    title={item.label}
                    aria-label={item.label}
                    style={{ background: item.value }}
                    onClick={() => { setMenuOpen(false); props.onSetColor?.(item.value); }}
                  />
                ))}
                <button className="text-btn color-reset" onClick={() => { setMenuOpen(false); props.onSetColor?.(null); }}>
                  Auto
                </button>
              </div>
            </>
          )}
          {props.onCreateSubsection && (
            <button onClick={() => { setMenuOpen(false); props.onCreateSubsection?.(); }}>
              <IconFolderPlus size={19} />
              Nueva subsección
            </button>
          )}
          {props.onRename && <button onClick={() => { setMenuOpen(false); props.onRename?.(); }}>Renombrar</button>}
          {props.onDelete && (
            <button className="danger-item" onClick={() => { setMenuOpen(false); props.onDelete?.(); }}>
              <IconTrash size={19} />
              Eliminar sección
            </button>
          )}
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
  pinned: boolean;
  accent: string;
  onOpen: () => void;
  onMove: (folder: string) => void;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
  onTogglePin: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
        <strong>
          {props.pinned && <IconStar size={15} />}
          {props.note.title || 'Sin título'}
        </strong>
        <span>
          {props.showFolder ? `${sectionLabel(props.note.folder)} · ` : ''}
          {formatNoteDate(props.note.updated)}
        </span>
      </button>
      <button className="icon-btn quiet note-more" title="Acciones de la nota" onClick={() => { setMenuOpen((open) => !open); setMoveOpen(false); setConfirmDelete(false); }}>
        <IconMore size={19} />
      </button>
      {menuOpen && (
        <RowMenu onClose={() => { setMenuOpen(false); setMoveOpen(false); setConfirmDelete(false); }}>
          <button onClick={() => { setMenuOpen(false); props.onTogglePin(); }}>
            <IconStar size={19} />
            {props.pinned ? 'Quitar de destacadas' : 'Destacar'}
          </button>
          <button onClick={() => setMoveOpen((open) => !open)}>
            <IconMove size={19} />
            Mover a…
          </button>
          {moveOpen && (
            <div className="menu-sub">
              <button onClick={() => { setMenuOpen(false); props.onMove(''); }}>Sin sección</button>
              {props.folders.map((folder) => (
                <button key={folder} onClick={() => { setMenuOpen(false); props.onMove(folder); }}>
                  {folder}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => { setMenuOpen(false); props.onDuplicate(); }}>
            <IconCopy size={19} />
            Duplicar
          </button>
          <button onClick={() => { setMenuOpen(false); props.onExport(); }}>
            <IconDownload size={19} />
            Exportar (.md)
          </button>
          {confirmDelete ? (
            <button className="danger-item" onClick={() => { setMenuOpen(false); props.onDelete(); }}>
              <IconTrash size={19} />
              Confirmar eliminación
            </button>
          ) : (
            <button className="danger-item" onClick={() => setConfirmDelete(true)}>
              <IconTrash size={19} />
              Eliminar
            </button>
          )}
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
    const width = Math.max(188, menu.offsetWidth);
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
  if (status === 'synced') return 'Al día';
  if (status === 'offline') return 'Sin conexión';
  if (status === 'syncing') return 'Guardando…';
  if (status === 'error') return 'Error al sincronizar';
  return 'Conectar nube';
}

function formatNoteDate(value: string) {
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('es', { day: 'numeric', month: 'short' });
}
