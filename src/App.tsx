import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  Folder,
  GithubSettings,
  GlobalFold,
  Note,
  SyncConflict,
  SyncStatus,
  Theme,
  ViewMode,
} from './types';
import {
  deleteNoteRecord,
  getMeta,
  loadAppSettings,
  loadFolders,
  loadGithubSettings,
  loadNotes,
  saveAppSettings,
  saveFolders,
  saveGithubSettings,
  saveNote,
  saveNotes,
  setMeta,
} from './lib/db';
import { starterFolders, starterNotes } from './lib/starter';
import { appendInboxEntry, createNote, findInbox, findNoteByRoute, liveNotes, touchNote } from './lib/notes';
import {
  discardDraftNotes,
  draftsToDiscard,
  forgetDraft,
  isUntouchedBlankDraft,
  loadDraftState,
  markDraftTouched,
  registerDraft,
  saveDraftState,
} from './lib/drafts';
import { duplicateNote, softDeleteNote } from './lib/noteActions';
import {
  dropFolderKeys,
  dropFolderList,
  expandFolderPath,
  remapFolderList,
  remapFolderRecord,
  toggleCollapsedPath,
  togglePinnedId,
} from './lib/sidebarPrefs';
import { noteHasTag } from './lib/tags';
import { searchNotes } from './lib/search';
import { computeBacklinks } from './lib/backlinks';
import { headingAtLine, parseHeadings } from './lib/markdown';
import { globalFoldLabel, hiddenLineSet, nextGlobalFold, toggleFoldedLine } from './lib/fold';
import { collectTodos, cycleHeadingTodo, openTodos, setDueDateOnLine, toggleTodoOnLine } from './lib/todos';
import { insertWikilink, resolveNote, suggestNotes, wikilinkQueryAt } from './lib/wikilinks';
import { dateQueryAt, filterDateShortcuts, insertDueDateAt, todayIso } from './lib/dates';
import { switcherItems, type SwitcherItem } from './lib/switcher';
import {
  restoreDeletedFolder,
  restoreDeletedNote,
  restoreFolderSettings,
  snapshotFolderDelete,
  snapshotNoteDelete,
  UNDO_DELETE_MS,
  undoToastLabel,
  type DeleteUndo,
} from './lib/undoDelete';
import { renderMarkdown } from './lib/render';
import { exportAllZip, exportNoteMarkdown } from './lib/export';
import { AutoSyncEngine, formatSyncStatus } from './lib/autoSync';
import { metadataFromState } from './lib/orgNotesMeta';
import { hasPendingLocalChanges, resolveConflictKeepLocal, resolveConflictKeepRemote } from './lib/sync';
import { loadSyncState } from './lib/syncState';
import { titleFromBody } from './lib/frontmatter';
import {
  createFolder,
  deleteFolder,
  ensureFolderPath,
  ensureFoldersFromNotes,
  folderIsEmpty,
  moveNoteToFolder,
  renameFolder,
  renamedFolderPath,
  upsertFolder,
} from './lib/folders';
import { continueListOnEnter, indentListLine, isListLine } from './lib/lists';
import { replaceFolderPrefix } from './lib/paths';
import { folderName, liveFolderPaths, sectionColor, sectionLabel } from './lib/folderUi';
import { Sidebar } from './components/Sidebar';
import { PendientesView, type PendientesMode } from './components/Pendientes';
import { UndoToast } from './components/Toast';
import { IconChevron, IconMenu, IconMore } from './components/Icons';

type Route = { kind: 'home' } | { kind: 'note'; slug: string } | { kind: 'todos'; mode: PendientesMode };

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  if (hash.startsWith('/n/')) return { kind: 'note', slug: decodeURIComponent(hash.slice(3)) };
  if (hash === '/calendario' || hash === '/pendientes/calendario') return { kind: 'todos', mode: 'calendario' };
  if (hash === '/pendientes') return { kind: 'todos', mode: 'lista' };
  return { kind: 'home' };
}

function go(route: Route) {
  if (route.kind === 'note') window.location.hash = `#/n/${encodeURIComponent(route.slug)}`;
  else if (route.kind === 'todos') window.location.hash = route.mode === 'calendario' ? '#/calendario' : '#/pendientes';
  else window.location.hash = '#/';
}

function isMod(e: KeyboardEvent) {
  return e.metaKey || e.ctrlKey;
}

export default function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [ready, setReady] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [folderDialog, setFolderDialog] = useState<{ mode: 'create' | 'rename'; parent?: string; path?: string } | null>(null);
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 860);
  const [route, setRoute] = useState<Route>(parseRoute);
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);
  const [github, setGithub] = useState<GithubSettings>(loadGithubSettings);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [folds, setFolds] = useState<Record<string, number[]>>({});
  const [globalFold, setGlobalFold] = useState<GlobalFold>('all');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [undo, setUndo] = useState<DeleteUndo | null>(null);
  const saveTimer = useRef<number | null>(null);
  const undoTimer = useRef<number | null>(null);
  const undoRef = useRef<DeleteUndo | null>(null);
  const notesRef = useRef<Note[]>([]);
  const foldersRef = useRef<Folder[]>([]);
  const settingsRef = useRef<AppSettings>(settings);
  const githubRef = useRef<GithubSettings>(github);
  const currentIdRef = useRef<string | null>(null);
  const engineRef = useRef<AutoSyncEngine | null>(null);
  const applyingRemote = useRef(false);
  notesRef.current = notes;
  foldersRef.current = folders;
  settingsRef.current = settings;
  githubRef.current = github;

  const current = useMemo(() => {
    if (route.kind !== 'note') return null;
    return findNoteByRoute(notes, route.slug) ?? null;
  }, [notes, route]);
  currentIdRef.current = current?.id ?? null;

  const visibleNotes = useMemo(() => {
    const hits = searchNotes(notes, query);
    return hits.map((h) => h.note).filter((n) => (tag ? noteHasTag(n, tag) : true));
  }, [notes, query, tag]);

  const listedNotes = useMemo(
    () => liveNotes(notes).filter((n) => (tag ? noteHasTag(n, tag) : true)),
    [notes, tag],
  );

  const backlinks = useMemo(() => computeBacklinks(notes), [notes]);
  const todos = useMemo(() => collectTodos(notes), [notes]);
  const openCount = useMemo(() => openTodos(notes).length, [notes]);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    saveAppSettings(settings);
  }, [settings]);

  useEffect(() => {
    (async () => {
      let stored = await loadNotes();
      let storedFolders = await loadFolders();
      const seeded = await getMeta<boolean>('seeded');
      if (!seeded && stored.filter((n) => !n.deleted).length === 0) {
        stored = starterNotes();
        storedFolders = starterFolders();
        await saveNotes(stored);
        await saveFolders(storedFolders);
        await setMeta('seeded', true);
      }
      storedFolders = ensureFoldersFromNotes(storedFolders, stored);
      await saveFolders(storedFolders);
      const savedFolds = (await getMeta<Record<string, number[]>>('folds')) ?? {};
      const draftState = loadDraftState();
      const leftover = draftsToDiscard(stored, draftState);
      if (leftover.length) {
        let nextDrafts = draftState;
        for (const note of leftover) {
          nextDrafts = forgetDraft(nextDrafts, note.id);
          if (!note.githubSha) await deleteNoteRecord(note.id);
        }
        saveDraftState(nextDrafts);
        stored = discardDraftNotes(stored, leftover);
        await saveNotes(stored);
      }
      setNotes(stored);
      setFolders(storedFolders);
      setFolds(savedFolds);
      setReady(true);
      if (!window.location.hash) {
        const last = stored.find((n) => n.id === settings.lastNoteId && !n.deleted);
        if (last && window.innerWidth > 860) go({ kind: 'note', slug: last.id });
      }
    })().catch((err) => {
      console.error(err);
      setReady(true);
    });
    // Load once on boot. Re-running when lastNoteId changes would discard a freshly created empty draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notifyLocalChange = useCallback(() => {
    if (applyingRemote.current) return;
    engineRef.current?.notifyLocalChange();
  }, []);

  const notifyStructuralChange = useCallback(() => {
    if (applyingRemote.current) return;
    engineRef.current?.notifyStructuralChange();
  }, []);

  const persist = useCallback((next: Note) => {
    setNotes((prev) => {
      const updated = prev.map((n) => (n.id === next.id ? next : n));
      notesRef.current = updated;
      return updated;
    });
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveNote(next);
    }, 180);
    notifyLocalChange();
  }, [notifyLocalChange]);

  const persistNow = useCallback(async (nextNotes: Note[], structural = false, holdSync = false) => {
    setNotes(nextNotes);
    notesRef.current = nextNotes;
    await saveNotes(nextNotes);
    if (holdSync) return;
    if (structural) notifyStructuralChange();
    else notifyLocalChange();
  }, [notifyLocalChange, notifyStructuralChange]);

  const discardEmptyDrafts = useCallback(async (keepId?: string | null) => {
    const state = loadDraftState();
    const discarded = draftsToDiscard(notesRef.current, state, keepId);
    if (!discarded.length) return notesRef.current;
    let nextState = state;
    for (const note of discarded) {
      nextState = forgetDraft(nextState, note.id);
      if (!note.githubSha) await deleteNoteRecord(note.id);
    }
    saveDraftState(nextState);
    const next = discardDraftNotes(notesRef.current, discarded);
    const discardedIds = new Set(discarded.map((note) => note.id));
    setSettings((s) => ({
      ...s,
      lastNoteId: s.lastNoteId && discardedIds.has(s.lastNoteId) ? keepId ?? null : s.lastNoteId,
      pinnedNotes: s.pinnedNotes.filter((id) => !discardedIds.has(id)),
    }));
    await persistNow(next);
    return next;
  }, [persistNow]);

  useEffect(() => {
    const onLeave = () => {
      void discardEmptyDrafts();
    };
    window.addEventListener('pagehide', onLeave);
    return () => window.removeEventListener('pagehide', onLeave);
  }, [discardEmptyDrafts]);

  const persistFolders = useCallback(async (nextFolders: Folder[], holdSync = false) => {
    setFolders(nextFolders);
    foldersRef.current = nextFolders;
    await saveFolders(nextFolders);
    if (!holdSync) notifyStructuralChange();
  }, [notifyStructuralChange]);

  const clearUndoTimer = useCallback(() => {
    if (undoTimer.current) {
      window.clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
  }, []);

  const finishUndoWindow = useCallback(() => {
    clearUndoTimer();
    undoRef.current = null;
    setUndo(null);
    engineRef.current?.resume();
    engineRef.current?.notifyStructuralChange();
  }, [clearUndoTimer]);

  const beginUndo = useCallback((snapshot: DeleteUndo) => {
    clearUndoTimer();
    undoRef.current = snapshot;
    setUndo(snapshot);
    engineRef.current?.pause();
    undoTimer.current = window.setTimeout(() => {
      finishUndoWindow();
    }, UNDO_DELETE_MS);
  }, [clearUndoTimer, finishUndoWindow]);

  const openNote = useCallback((note: Note) => {
    void discardEmptyDrafts(note.id);
    setSettings((s) => ({ ...s, lastNoteId: note.id, selectedFolder: note.folder }));
    setDrawerOpen(false);
    go({ kind: 'note', slug: note.id });
  }, [discardEmptyDrafts]);

  const openOrCreate = useCallback(
    async (target: string) => {
      const found = resolveNote(target, notes);
      if (found) {
        const note = notes.find((n) => n.id === found.id);
        if (note) openNote(note);
        return;
      }
      const created = createNote(target, notes, `# ${target}\n\n`, current?.folder ?? '');
      const next = [...notes, created];
      await persistNow(next);
      openNote(created);
    },
    [current?.folder, notes, openNote, persistNow],
  );

  const updateBody = useCallback(
    (note: Note, body: string) => {
      const next = touchNote(note, { body, title: titleFromBody(body, note.title) });
      const drafts = loadDraftState();
      if (drafts.ids.includes(note.id) && (body !== note.body || !isUntouchedBlankDraft(next))) {
        saveDraftState(markDraftTouched(drafts, note.id));
      }
      persist(next);
    },
    [persist],
  );

  const createBlank = useCallback(async (folder = '') => {
    const remaining = await discardEmptyDrafts();
    const created = createNote('Nueva nota', remaining, undefined, folder);
    if (folder) await persistFolders(ensureFolderPath(folders, folder));
    await persistNow([...remaining, created]);
    saveDraftState(registerDraft(loadDraftState(), created.id));
    setSettings((s) => ({ ...s, viewMode: 'edit', selectedFolder: folder }));
    openNote(created);
  }, [discardEmptyDrafts, folders, openNote, persistFolders, persistNow]);

  const moveNote = useCallback(async (note: Note, folder: string) => {
    const moved = moveNoteToFolder(note, folder, notes);
    if (folder) await persistFolders(ensureFolderPath(folders, folder));
    await persistNow(notes.map((item) => (item.id === note.id ? moved : item)), true);
    setSettings((s) => ({ ...s, selectedFolder: folder }));
  }, [folders, notes, persistFolders, persistNow]);

  const syncNow = useCallback(async () => {
    if (!githubRef.current.repo || !githubRef.current.token) {
      setSettingsOpen(true);
      return;
    }
    await engineRef.current?.syncNow();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const engine = new AutoSyncEngine({
      getSnapshot: () => {
        const drafts = loadDraftState();
        const skipNoteIds = drafts.ids.filter((id) => !drafts.touched.includes(id));
        return {
          notes: notesRef.current,
          folders: foldersRef.current,
          metadata: metadataFromState(settingsRef.current, foldersRef.current, notesRef.current),
          github: githubRef.current,
          skipNoteIds,
        };
      },
      applyResult: async (result) => {
        applyingRemote.current = true;
        try {
          setNotes(result.notes);
          notesRef.current = result.notes;
          await saveNotes(result.notes);
          setFolders(result.folders);
          foldersRef.current = result.folders;
          await saveFolders(result.folders);
          setSettings((current) => ({
            ...current,
            sectionColors: result.metadata.sectionColors,
            pinnedNotes: result.metadata.pinnedNotes,
            pinnedFolders: result.metadata.pinnedFolders,
          }));
        } finally {
          applyingRemote.current = false;
        }
      },
      onState: (state) => {
        setSyncStatus(state.status);
        setSyncMessage(formatSyncStatus(state));
        setConflicts(state.conflicts);
      },
      isOnline: () => navigator.onLine,
    });
    engineRef.current = engine;
    engine.start();
    if (hasPendingLocalChanges(notesRef.current, foldersRef.current, loadSyncState().metadataDirty)) {
      engine.notifyLocalChange();
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') engine.notifyFocus();
    };
    const onFocus = () => engine.notifyFocus();
    const onOnline = () => engine.notifyOnline();
    const onOffline = () => engine.notifyOffline();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) engine.notifyOffline();

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      engine.stop();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCaptureOpen(false);
        setSwitcherOpen(false);
        setSettingsOpen(false);
        setFolderDialog(null);
        setDrawerOpen(false);
      }
      if (isMod(e) && (e.key === '\\' || e.key.toLowerCase() === 'b')) {
        e.preventDefault();
        if (window.innerWidth <= 860) setDrawerOpen((open) => !open);
        else setSettings((s) => ({ ...s, sidebarCollapsed: !s.sidebarCollapsed }));
      }
      if (isMod(e) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCaptureOpen(false);
        setSwitcherOpen(true);
      }
      if (isMod(e) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setSwitcherOpen(true);
      }
      if (isMod(e) && e.key.toLowerCase() === 'e' && current) {
        e.preventDefault();
        setSettings((s) => ({
          ...s,
          viewMode: s.viewMode === 'preview' ? 'edit' : 'preview',
        }));
      }
      if (isMod(e) && e.key === 'Enter' && current) {
        const active = document.activeElement;
        if (active instanceof HTMLTextAreaElement && active.dataset.line) {
          e.preventDefault();
          const line = Number(active.dataset.line);
          updateBody(current, toggleTodoOnLine(current.body, line));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, updateBody]);

  const showList = route.kind === 'home' || (!current && route.kind !== 'todos');

  if (!ready) {
    return <div className="pane muted">Cargando notas…</div>;
  }

  const sidebarCollapsed = settings.sidebarCollapsed && !narrow;

  return (
    <div className={`app ${showList ? 'show-list' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${drawerOpen ? 'drawer-open' : ''} ${undo ? 'undo-open' : ''}`}>
      {drawerOpen && <button className="drawer-backdrop" aria-label="Cerrar barra lateral" onClick={() => setDrawerOpen(false)} />}
      <Sidebar
        notes={notes}
        listedNotes={listedNotes}
        folders={folders}
        visibleNotes={visibleNotes}
        currentId={current?.id ?? null}
        query={query}
        tag={tag}
        todoCount={openCount}
        theme={settings.theme}
        collapsed={sidebarCollapsed}
        collapsedFolders={settings.collapsedFolders}
        selectedFolder={settings.selectedFolder}
        syncStatus={syncStatus}
        syncMessage={syncMessage}
        onQuery={setQuery}
        onOpenNote={openNote}
        sectionColors={settings.sectionColors}
        pinnedNotes={settings.pinnedNotes}
        pinnedFolders={settings.pinnedFolders}
        pinnedCollapsed={settings.pinnedCollapsed}
        drawerOpen={drawerOpen}
        onSelectFolder={(folder) => {
          void discardEmptyDrafts();
          setSettings((s) => ({
            ...s,
            selectedFolder: folder,
            collapsedFolders: expandFolderPath(s.collapsedFolders, folder),
          }));
        }}
        onCreateNote={(folder) => void createBlank(folder ?? settings.selectedFolder)}
        onCreateFolder={(parent) => setFolderDialog({ mode: 'create', parent })}
        onRenameFolder={(path) => setFolderDialog({ mode: 'rename', path })}
        onDeleteFolder={(path) => {
          const empty = folderIsEmpty(folders, notes, path);
          const message = empty
            ? `¿Eliminar la sección “${folderName(path)}”?`
            : `La sección “${folderName(path)}” tiene notas. Se moverán a Sin sección y no se perderá ninguna. ¿Continuar?`;
          if (!confirm(message)) return;
          const snapshot = snapshotFolderDelete(path, folders, notes, settings);
          beginUndo(snapshot);
          const next = deleteFolder(folders, notes, path, 'root');
          void persistFolders(next.folders, true);
          void persistNow(next.notes, true, true);
          setSettings((s) => ({
            ...s,
            sectionColors: dropFolderKeys(s.sectionColors, path),
            pinnedFolders: dropFolderList(s.pinnedFolders, path),
            collapsedFolders: dropFolderList(s.collapsedFolders, path),
            selectedFolder: s.selectedFolder === path || s.selectedFolder.startsWith(`${path}/`) ? '' : s.selectedFolder,
          }));
          engineRef.current?.markMetadataDirty();
        }}
        onMoveNote={(note, folder) => void moveNote(note, folder)}
        onDuplicateNote={(note) => {
          void (async () => {
            const remaining = await discardEmptyDrafts(note.id);
            const copy = duplicateNote(note, remaining);
            await persistNow([...remaining, copy]);
            openNote(copy);
          })();
        }}
        onExportNote={(note) => exportNoteMarkdown(note)}
        onDeleteNote={(note) => {
          void (async () => {
            const snapshot = snapshotNoteDelete(note, settingsRef.current.pinnedNotes);
            beginUndo(snapshot);
            const next = notesRef.current.map((item) => (item.id === note.id ? softDeleteNote(item) : item));
            saveDraftState(forgetDraft(loadDraftState(), note.id));
            await persistNow(next, true, true);
            setSettings((s) => ({ ...s, pinnedNotes: s.pinnedNotes.filter((id) => id !== note.id) }));
            if (currentIdRef.current === note.id) go({ kind: 'home' });
          })();
        }}
        onTogglePinNote={(note) => {
          setSettings((s) => ({ ...s, pinnedNotes: togglePinnedId(s.pinnedNotes, note.id) }));
          engineRef.current?.markMetadataDirty();
        }}
        onTogglePinFolder={(path) => {
          setSettings((s) => ({ ...s, pinnedFolders: togglePinnedId(s.pinnedFolders, path) }));
          engineRef.current?.markMetadataDirty();
        }}
        onSetSectionColor={(path, color) => {
          setSettings((s) => {
            const next = { ...s.sectionColors };
            if (!color) delete next[path];
            else next[path] = color;
            return { ...s, sectionColors: next };
          });
          engineRef.current?.markMetadataDirty();
        }}
        onToggleFolder={(path) => {
          setSettings((s) => ({
            ...s,
            collapsedFolders: toggleCollapsedPath(s.collapsedFolders, path),
          }));
        }}
        onTogglePinnedCollapsed={() => setSettings((s) => ({ ...s, pinnedCollapsed: !s.pinnedCollapsed }))}
        onCloseDrawer={() => setDrawerOpen(false)}
        onToggleCollapsed={() => {
          if (window.innerWidth <= 860) setDrawerOpen((open) => !open);
          else setSettings((s) => ({ ...s, sidebarCollapsed: !s.sidebarCollapsed }));
        }}
        onCapture={() => setCaptureOpen(true)}
        onSearch={() => setSwitcherOpen(true)}
        onTodos={() => {
          void discardEmptyDrafts();
          setDrawerOpen(false);
          go({ kind: 'todos', mode: 'lista' });
        }}
        onTheme={() => setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }))}
        onSettings={() => setSettingsOpen(true)}
        onSync={() => void syncNow()}
      />

      <main className="main">
        {route.kind === 'todos' ? (
          <PendientesView
            items={todos}
            folders={folders}
            sectionColors={settings.sectionColors}
            mode={route.mode}
            onMode={(mode) => go({ kind: 'todos', mode })}
            onBack={() => go({ kind: 'home' })}
            onOpen={(id, line) => {
              const note = notes.find((n) => n.id === id);
              if (note) {
                openNote(note);
                window.setTimeout(() => {
                  document.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' });
                }, 50);
              }
            }}
            onToggle={(id, line) => {
              const note = notes.find((n) => n.id === id);
              if (note) persist(touchNote(note, { body: toggleTodoOnLine(note.body, line) }));
            }}
            onDue={(id, line, iso) => {
              const note = notes.find((n) => n.id === id);
              if (note) persist(touchNote(note, { body: setDueDateOnLine(note.body, line, iso) }));
            }}
          />
        ) : current ? (
          <NoteView
            note={current}
            notes={notes}
            mode={settings.viewMode}
            theme={settings.theme}
            folded={folds[current.id] ?? []}
            globalFold={globalFold}
            backlinks={backlinks.get(current.id) ?? []}
            onMode={(viewMode) => setSettings((s) => ({ ...s, viewMode }))}
            onTheme={(theme) => setSettings((s) => ({ ...s, theme }))}
            folders={liveFolderPaths(folders)}
            sectionColors={settings.sectionColors}
            onFolder={(folder) => void moveNote(current, folder)}
            onBack={() => {
              void discardEmptyDrafts();
              go({ kind: 'home' });
            }}
            onMenu={() => setDrawerOpen(true)}
            onBody={(body) => updateBody(current, body)}
            onToggleFold={(line) => {
              const next = { ...folds, [current.id]: toggleFoldedLine(folds[current.id] ?? [], line) };
              setFolds(next);
              setGlobalFold('all');
              void setMeta('folds', next);
            }}
            onCycleFold={() => setGlobalFold((level) => nextGlobalFold(level))}
            onToggleTodo={(line) => updateBody(current, toggleTodoOnLine(current.body, line))}
            onCycleTodo={(line) => updateBody(current, cycleHeadingTodo(current.body, line))}
            onWiki={(target) => void openOrCreate(target)}
            onTag={(value) => {
              setTag(null);
              setQuery(`#${value}`);
              go({ kind: 'home' });
            }}
            onOpenBacklink={(id) => {
              const note = notes.find((n) => n.id === id);
              if (note) openNote(note);
            }}
            onExport={() => exportNoteMarkdown(current)}
            onDelete={async () => {
              if (!confirm(`¿Eliminar “${current.title}”?`)) return;
              const snapshot = snapshotNoteDelete(current, settings.pinnedNotes);
              beginUndo(snapshot);
              const next = notes.map((n) => (n.id === current.id ? softDeleteNote(n) : n));
              saveDraftState(forgetDraft(loadDraftState(), current.id));
              await persistNow(next, true, true);
              setSettings((s) => ({ ...s, pinnedNotes: s.pinnedNotes.filter((id) => id !== current.id) }));
              go({ kind: 'home' });
            }}
          />
        ) : (
          <div className="pane empty-main">
            <p>Elige una nota o crea una nueva.</p>
            <p className="muted">Usa la barra lateral, Buscar o Captura rápida.</p>
          </div>
        )}
      </main>

      <button className={`fab ${route.kind === 'note' || route.kind === 'todos' ? 'fab-over-note' : ''}`} onClick={() => setCaptureOpen(true)} aria-label="Captura rápida">+</button>

      {captureOpen && (
        <CaptureModal
          onClose={() => setCaptureOpen(false)}
          onCreate={async (title) => {
            const remaining = await discardEmptyDrafts();
            const created = createNote(title || 'Nueva nota', remaining, undefined, current?.folder ?? '');
            await persistNow([...remaining, created]);
            setCaptureOpen(false);
            setSettings((s) => ({ ...s, viewMode: 'edit' }));
            openNote(created);
          }}
          onInbox={async (text) => {
            let inbox = findInbox(notes);
            let next = notes;
            if (!inbox) {
              inbox = createNote('Inbox', notes, '# Inbox\n\n');
              next = [...notes, inbox];
            }
            const updated = appendInboxEntry(inbox, text);
            next = next.map((n) => (n.id === updated.id ? updated : n));
            await persistNow(next);
            setCaptureOpen(false);
            openNote(updated);
          }}
        />
      )}

      {switcherOpen && (
        <SwitcherModal
          notes={liveNotes(notes)}
          folders={folders}
          sectionColors={settings.sectionColors}
          onClose={() => setSwitcherOpen(false)}
          onPick={(item) => {
            setSwitcherOpen(false);
            if (item.kind === 'note') {
              const note = notes.find((entry) => entry.id === item.id);
              if (note) openNote(note);
              return;
            }
            if (item.kind === 'section') {
              setSettings((s) => ({ ...s, selectedFolder: item.path }));
              go({ kind: 'home' });
              return;
            }
            if (item.kind === 'todos') {
              go({ kind: 'todos', mode: 'lista' });
              return;
            }
            if (item.kind === 'calendar') {
              go({ kind: 'todos', mode: 'calendario' });
              return;
            }
            void (async () => {
              const remaining = await discardEmptyDrafts();
              const created = createNote(item.query || 'Nueva nota', remaining, undefined, current?.folder ?? settings.selectedFolder);
              await persistNow([...remaining, created]);
              setSettings((s) => ({ ...s, viewMode: 'edit' }));
              openNote(created);
            })();
          }}
        />
      )}

      {undo && (
        <UndoToast
          message={undoToastLabel(undo.kind)}
          onUndo={() => {
            void (async () => {
              const snapshot = undoRef.current;
              if (!snapshot) return;
              clearUndoTimer();
              if (snapshot.kind === 'note') {
                const next = restoreDeletedNote(notesRef.current, snapshot);
                await persistNow(next, true, true);
                if (snapshot.pinned) {
                  setSettings((s) => ({ ...s, pinnedNotes: s.pinnedNotes.includes(snapshot.note.id) ? s.pinnedNotes : [...s.pinnedNotes, snapshot.note.id] }));
                }
                const restored = next.find((note) => note.id === snapshot.note.id);
                if (restored) openNote(restored);
              } else {
                const restored = restoreDeletedFolder(foldersRef.current, notesRef.current, snapshot);
                await persistFolders(restored.folders, true);
                await persistNow(restored.notes, true, true);
                setSettings((s) => restoreFolderSettings(s, snapshot));
              }
              undoRef.current = null;
              setUndo(null);
              engineRef.current?.resume();
              engineRef.current?.notifyStructuralChange();
            })();
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          github={github}
          syncMessage={syncMessage}
          onClose={() => setSettingsOpen(false)}
          onSave={(next) => {
            githubRef.current = next;
            setGithub(next);
            saveGithubSettings(next);
            if (next.repo.trim() && next.token.trim()) void engineRef.current?.syncNow();
          }}
          onSync={() => void syncNow()}
          onExportAll={() => void exportAllZip(notes)}
        />
      )}

      {folderDialog && (
        <FolderModal
          mode={folderDialog.mode}
          initial={folderDialog.mode === 'rename' && folderDialog.path ? folderName(folderDialog.path) : ''}
          parent={folderDialog.parent}
          onClose={() => setFolderDialog(null)}
          onSave={async (name) => {
            if (folderDialog.mode === 'create') {
              const created = createFolder(name, folders, folderDialog.parent ?? '');
              await persistFolders(upsertFolder(folders, created));
              setSettings((s) => ({ ...s, selectedFolder: created.path }));
            } else if (folderDialog.path) {
              const from = folderDialog.path;
              const next = renameFolder(folders, notes, from, name);
              const dest = renamedFolderPath(folders, next.folders, from);
              await persistFolders(next.folders);
              await persistNow(next.notes, true);
              setSettings((s) => ({
                ...s,
                sectionColors: remapFolderRecord(s.sectionColors, from, dest),
                pinnedFolders: remapFolderList(s.pinnedFolders, from, dest),
                collapsedFolders: remapFolderList(s.collapsedFolders, from, dest),
                selectedFolder: s.selectedFolder === from || s.selectedFolder.startsWith(`${from}/`)
                  ? replaceFolderPrefix(s.selectedFolder, from, dest)
                  : s.selectedFolder,
              }));
              engineRef.current?.markMetadataDirty();
            }
            setFolderDialog(null);
          }}
        />
      )}

      {conflicts.length > 0 && (
        <ConflictModal
          conflicts={conflicts}
          onKeepLocal={async (conflict) => {
            const note = notes.find((n) => n.id === conflict.noteId);
            if (!note) return;
            const next = notes.map((n) => (n.id === note.id ? resolveConflictKeepLocal(n, conflict.remoteSha) : n));
            await persistNow(next);
            setConflicts((list) => {
              const remaining = list.filter((c) => c.noteId !== conflict.noteId);
              if (!remaining.length) {
                engineRef.current?.clearConflicts();
                void syncNow();
              }
              return remaining;
            });
          }}
          onKeepRemote={async (conflict) => {
            const note = notes.find((n) => n.id === conflict.noteId);
            if (!note) return;
            const next = notes.map((n) => (n.id === note.id ? resolveConflictKeepRemote(n, conflict) : n));
            await persistNow(next);
            setConflicts((list) => {
              const remaining = list.filter((c) => c.noteId !== conflict.noteId);
              if (!remaining.length) {
                engineRef.current?.clearConflicts();
                void syncNow();
              }
              return remaining;
            });
          }}
          onKeepBoth={async (conflict) => {
            const note = notes.find((n) => n.id === conflict.noteId);
            if (!note) return;
            const copy = createNote(`${note.title} (local)`, notes, note.body, note.folder);
            const resolved = resolveConflictKeepRemote(note, conflict);
            await persistNow([...notes.map((n) => (n.id === note.id ? resolved : n)), copy]);
            setConflicts((list) => {
              const remaining = list.filter((c) => c.noteId !== conflict.noteId);
              if (!remaining.length) {
                engineRef.current?.clearConflicts();
                void syncNow();
              }
              return remaining;
            });
          }}
        />
      )}
    </div>
  );
}

function NoteView(props: {
  note: Note;
  notes: Note[];
  folders: string[];
  sectionColors: Record<string, string>;
  mode: ViewMode;
  theme: Theme;
  folded: number[];
  globalFold: GlobalFold;
  backlinks: { fromId: string; fromTitle: string; snippet: string }[];
  onMode: (mode: ViewMode) => void;
  onTheme: (theme: Theme) => void;
  onFolder: (folder: string) => void;
  onBack: () => void;
  onMenu: () => void;
  onBody: (body: string) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
  onToggleTodo: (line: number) => void;
  onCycleTodo: (line: number) => void;
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
  onOpenBacklink: (id: string) => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const { note, mode } = props;
  const showEdit = mode === 'edit' || mode === 'split';
  const showPreview = mode === 'preview' || mode === 'split';
  const html = useMemo(
    () => renderMarkdown(note.body, { notes: props.notes, foldedLines: props.folded, globalFold: props.globalFold }),
    [note.body, props.notes, props.folded, props.globalFold],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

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
            <h2>{note.title}</h2>
          </div>
          <label className="section-chip" style={{ ['--section' as string]: sectionColor(note.folder, props.sectionColors) }}>
            <span className="section-dot" />
            <select value={note.folder} onChange={(e) => props.onFolder(e.target.value)} aria-label="Sección de la nota">
              <option value="">Sin sección</option>
              {props.folders.map((folder) => (
                <option key={folder} value={folder}>{folder.replaceAll('/', ' / ')}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="toolbar">
          <div className="mode-switch" role="group" aria-label="Modo de la nota">
            <button className={`pill ${mode === 'edit' ? 'active' : ''}`} onClick={() => props.onMode('edit')}>Editar</button>
            <button className={`pill ${mode === 'preview' ? 'active' : ''}`} onClick={() => props.onMode('preview')}>Vista</button>
            <button className={`pill desktop-only ${mode === 'split' ? 'active' : ''}`} onClick={() => props.onMode('split')}>Dividido</button>
          </div>
          <button className="text-btn desktop-only" onClick={props.onCycleFold} title="Cambiar plegado">
            {globalFoldLabel(props.globalFold)}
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
                <button className="mobile-only" onClick={() => { setMenuOpen(false); props.onCycleFold(); }}>
                  {globalFoldLabel(props.globalFold)}
                </button>
                <button onClick={() => { setMenuOpen(false); props.onExport(); }}>Exportar</button>
                <button className="mobile-only" onClick={() => { setMenuOpen(false); props.onTheme(props.theme === 'light' ? 'dark' : 'light'); }}>
                  {props.theme === 'light' ? 'Oscuro' : 'Claro'}
                </button>
                <button className="danger-item" onClick={() => { setMenuOpen(false); props.onDelete(); }}>Eliminar</button>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className={`workspace ${mode === 'split' ? 'split' : ''}`}>
        {showEdit && (
          <section className="pane">
            <LineEditor
              body={note.body}
              notes={props.notes}
              sectionColors={props.sectionColors}
              folded={props.folded}
              globalFold={props.globalFold}
              mode={mode}
              onBody={props.onBody}
              onToggleFold={props.onToggleFold}
              onCycleFold={props.onCycleFold}
              onToggleTodo={props.onToggleTodo}
              onWiki={props.onWiki}
            />
          </section>
        )}
        {showPreview && (
          <section className="pane">
            <Preview
              html={html}
              onToggleFold={props.onToggleFold}
              onToggleTodo={props.onToggleTodo}
              onWiki={props.onWiki}
              onTag={props.onTag}
              onCycleFold={props.onCycleFold}
            />
            <Backlinks items={props.backlinks} onOpen={props.onOpenBacklink} />
          </section>
        )}
      </div>
    </>
  );
}

function LineEditor(props: {
  body: string;
  notes: Note[];
  sectionColors: Record<string, string>;
  folded: number[];
  globalFold: GlobalFold;
  mode: ViewMode;
  onBody: (body: string) => void;
  onToggleFold: (line: number) => void;
  onCycleFold: () => void;
  onToggleTodo: (line: number) => void;
  onWiki: (target: string) => void;
}) {
  const lines = props.body.split('\n');
  const hidden = hiddenLineSet(props.body, props.folded, props.globalFold);
  const headings = new Map(parseHeadings(props.body).map((h) => [h.line, h.level]));
  const [active, setActive] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [wikiIndex, setWikiIndex] = useState(0);
  const [dateIndex, setDateIndex] = useState(0);
  const [wikiDismissed, setWikiDismissed] = useState(false);
  const [dateDismissed, setDateDismissed] = useState(false);
  const [pickingDate, setPickingDate] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    el.focus();
    const pos = Math.min(cursor, el.value.length);
    el.setSelectionRange(pos, pos);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el.parentElement ?? el);
    window.addEventListener('resize', resize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [active, lines[active], props.mode]);

  const query = wikiDismissed ? null : wikilinkQueryAt(lines[active] ?? '', cursor);
  const suggestions = query ? suggestNotes(query.query, props.notes) : [];
  const dateQuery = dateDismissed || query ? null : dateQueryAt(lines[active] ?? '', cursor);
  const dateOptions = dateQuery ? filterDateShortcuts(dateQuery.query) : [];
  const wikiOpen = Boolean(query && suggestions.length > 0);
  const dateOpen = Boolean(dateQuery);

  const setLine = (index: number, value: string) => {
    const next = [...lines];
    next[index] = value;
    props.onBody(next.join('\n'));
  };

  const applySuggestion = (title: string) => {
    if (!query) return;
    const inserted = insertWikilink(lines[active] ?? '', query.start, cursor, title);
    setLine(active, inserted.text);
    setCursor(inserted.cursor);
    setWikiIndex(0);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(inserted.cursor, inserted.cursor);
    });
  };

  const applyDueDate = (iso: string) => {
    if (!dateQuery) return;
    const inserted = insertDueDateAt(lines[active] ?? '', dateQuery.start, cursor, iso);
    setLine(active, inserted.text);
    setCursor(inserted.cursor);
    setDateIndex(0);
    setPickingDate(false);
    setDateDismissed(true);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(inserted.cursor, inserted.cursor);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    const value = lines[index] ?? '';
    const start = e.currentTarget.selectionStart;
    if (e.key === 'Tab' && !e.shiftKey && headingAtLine(props.body, index)) {
      e.preventDefault();
      props.onToggleFold(index);
      return;
    }
    if (e.key === 'Tab' && isListLine(value) && !headingAtLine(props.body, index)) {
      e.preventDefault();
      const indented = indentListLine(value, e.shiftKey ? -1 : 1);
      setLine(index, indented);
      const delta = indented.length - value.length;
      const nextCursor = Math.max(0, start + delta);
      setCursor(nextCursor);
      window.requestAnimationFrame(() => {
        inputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
      return;
    }
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      props.onCycleFold();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      props.onToggleTodo(index);
      return;
    }
    if (wikiOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setWikiIndex((index) => {
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        return (index + delta + suggestions.length) % suggestions.length;
      });
      return;
    }
    if (dateOpen && !pickingDate && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const total = dateOptions.length + 1;
      setDateIndex((index) => {
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        return (index + delta + total) % total;
      });
      return;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && wikiOpen) {
      e.preventDefault();
      applySuggestion(suggestions[wikiIndex]?.title ?? suggestions[0].title);
      return;
    }
    if (e.key === 'Enter' && dateOpen && !pickingDate) {
      e.preventDefault();
      if (dateIndex >= dateOptions.length) setPickingDate(true);
      else applyDueDate(dateOptions[dateIndex]?.iso ?? todayIso());
      return;
    }
    if (e.key === 'Escape' && wikiOpen) {
      e.preventDefault();
      setWikiDismissed(true);
      return;
    }
    if (e.key === 'Escape' && dateOpen) {
      e.preventDefault();
      setDateDismissed(true);
      setPickingDate(false);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const continued = continueListOnEnter(value, start);
      const next = [...lines];
      if (continued) {
        next[index] = continued.current;
        if (continued.exitList) {
          props.onBody(next.join('\n'));
          setActive(index);
          setCursor(continued.cursor);
          return;
        }
        next.splice(index + 1, 0, continued.next);
        props.onBody(next.join('\n'));
        setActive(index + 1);
        setCursor(continued.cursor);
        return;
      }
      next[index] = value.slice(0, start);
      next.splice(index + 1, 0, value.slice(start));
      props.onBody(next.join('\n'));
      setActive(index + 1);
      setCursor(0);
      return;
    }
    if (e.key === 'Backspace' && start === 0 && index > 0) {
      e.preventDefault();
      const prev = lines[index - 1];
      const next = [...lines];
      next[index - 1] = prev + value;
      next.splice(index, 1);
      props.onBody(next.join('\n'));
      setActive(index - 1);
      setCursor(prev.length);
      return;
    }
    if (e.key === 'ArrowUp' && index > 0) {
      e.preventDefault();
      let target = index - 1;
      while (target > 0 && hidden.has(target)) target -= 1;
      setActive(target);
      setCursor(Math.min(start, (lines[target] ?? '').length));
    }
    if (e.key === 'ArrowDown' && index < lines.length - 1) {
      e.preventDefault();
      let target = index + 1;
      while (target < lines.length - 1 && hidden.has(target)) target += 1;
      setActive(target);
      setCursor(Math.min(start, (lines[target] ?? '').length));
    }
  };

  return (
    <div className="lines">
      {lines.map((line, index) => {
        if (hidden.has(index)) return null;
        const headingLevel = headings.get(index);
        const heading = headingLevel != null;
        return (
          <div key={index} className={`line ${headingLevel != null ? `heading level-${Math.min(headingLevel, 3)}` : ''}`}>
            {heading ? (
              <button className="fold-btn" onClick={() => props.onToggleFold(index)} aria-label="Plegar sección">
                <IconChevron
                  size={18}
                  className={`section-chevron ${props.folded.includes(index) || props.globalFold !== 'all' ? 'closed' : 'open'}`}
                />
              </button>
            ) : (
              <span />
            )}
            {active === index ? (
              <div className="line-edit">
                <textarea
                  ref={inputRef}
                  className="line-input"
                  data-line={index}
                  rows={1}
                  value={line}
                  onChange={(e) => {
                    setLine(index, e.target.value);
                    setCursor(e.target.selectionStart);
                    setWikiDismissed(false);
                    setDateDismissed(false);
                    setWikiIndex(0);
                    setDateIndex(0);
                    e.currentTarget.style.height = 'auto';
                    e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                  }}
                  onClick={(e) => setCursor(e.currentTarget.selectionStart)}
                  onKeyUp={(e) => setCursor(e.currentTarget.selectionStart)}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text');
                    if (!text.includes('\n')) return;
                    e.preventDefault();
                    const start = e.currentTarget.selectionStart;
                    const end = e.currentTarget.selectionEnd;
                    const merged = line.slice(0, start) + text + line.slice(end);
                    const parts = merged.split('\n');
                    const next = [...lines];
                    next.splice(index, 1, ...parts);
                    props.onBody(next.join('\n'));
                    setActive(index + parts.length - 1);
                  }}
                />
                {wikiOpen && (
                  <div className="suggest suggest-pop" role="listbox" aria-label="Notas">
                    {suggestions.map((note, suggestionIndex) => (
                      <button
                        key={note.id}
                        type="button"
                        className={suggestionIndex === wikiIndex ? 'active' : ''}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applySuggestion(note.title)}
                      >
                        <span className="suggest-hit">
                          <strong>{note.title}</strong>
                          <span className="section-chip compact" style={{ ['--section' as string]: sectionColor(note.folder ?? '', props.sectionColors) }}>
                            <span className="section-dot" />
                            {sectionLabel(note.folder ?? '')}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {dateOpen && (
                  <div className="suggest suggest-pop date-pop" role="listbox" aria-label="Fecha">
                    {dateOptions.map((option, optionIndex) => (
                      <button
                        key={option.id}
                        type="button"
                        className={optionIndex === dateIndex ? 'active' : ''}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyDueDate(option.iso)}
                      >
                        {option.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={dateIndex === dateOptions.length ? 'active' : ''}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setPickingDate(true)}
                    >
                      Elegir fecha…
                    </button>
                    {pickingDate && (
                      <input
                        className="date-native"
                        type="date"
                        autoFocus
                        onChange={(e) => {
                          if (e.target.value) applyDueDate(e.target.value);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <button className="line-text" onClick={() => { setActive(index); setCursor(line.length); }}>
                {line || ' '}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Preview(props: {
  html: string;
  onToggleFold: (line: number) => void;
  onToggleTodo: (line: number) => void;
  onWiki: (target: string) => void;
  onTag: (tag: string) => void;
  onCycleFold: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!target) return;
      const action = target.dataset.action;
      if (action === 'toggle-fold') props.onToggleFold(Number(target.dataset.line));
      if (action === 'toggle-todo') props.onToggleTodo(Number(target.dataset.line));
      if (action === 'wikilink') {
        e.preventDefault();
        props.onWiki(target.dataset.target || '');
      }
      if (action === 'tag') {
        e.preventDefault();
        props.onTag(target.dataset.tag || '');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        props.onCycleFold();
      }
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
    };
  }, [props]);

  return <div className="preview" tabIndex={0} ref={ref} dangerouslySetInnerHTML={{ __html: props.html }} />;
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

function CaptureModal(props: {
  onClose: () => void;
  onCreate: (title: string) => void;
  onInbox: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'inbox' | 'note'>('inbox');
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Captura rápida</h3>
        <div className="mode-switch" role="group" aria-label="Destino de la captura">
          <button className={`pill ${mode === 'inbox' ? 'active' : ''}`} onClick={() => setMode('inbox')}>Añadir a Inbox</button>
          <button className={`pill ${mode === 'note' ? 'active' : ''}`} onClick={() => setMode('note')}>Nueva nota</button>
        </div>
        <textarea
          className="field"
          style={{ minHeight: '7rem', marginTop: '0.75rem' }}
          autoFocus
          placeholder={mode === 'inbox' ? 'Una idea, una tarea, un apunte…' : 'Título de la nota'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) {
              if (mode === 'inbox') props.onInbox(text);
              else props.onCreate(text.trim());
            }
          }}
        />
        <p className="hint capture-hint">Pulsa {typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'}Intro para guardar.</p>
        <div className="modal-actions">
          <button className="text-btn" onClick={props.onClose}>Cancelar</button>
          <button
            className="primary"
            disabled={!text.trim()}
            onClick={() => {
              if (!text.trim()) return;
              if (mode === 'inbox') props.onInbox(text);
              else props.onCreate(text.trim());
            }}
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

function SwitcherModal(props: {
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
                  <span>{item.kind === 'section' ? 'Sección' : item.kind === 'create' ? 'Nueva' : 'Ir'}</span>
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

function FolderModal(props: {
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

function SettingsModal(props: {
  github: GithubSettings;
  syncMessage: string;
  onClose: () => void;
  onSave: (settings: GithubSettings) => void;
  onSync: () => void;
  onExportAll: () => void;
}) {
  const [form, setForm] = useState(props.github);
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Sincronizar con GitHub</h3>
        <p className="settings-help">
          Las notas viven primero en este navegador. Para una copia privada, usa un repositorio
          distinto (por ejemplo <code>notas-privadas</code>) y un token fine-grained con permiso
          <strong> Contents: Read and write</strong>. El token se queda en este dispositivo.
          La sincronización automática mantiene notas, secciones, colores y Destacadas al día.
        </p>
        <div className="settings-form">
          <label className="hint">Repositorio (owner/repo)</label>
          <input className="field" value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} placeholder="gtgonza/notas-privadas" />
          <label className="hint">Rama</label>
          <input className="field" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} placeholder="main" />
          <label className="hint">Token personal</label>
          <input className="field" type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} placeholder="github_pat_…" />
        </div>
        <label className="toggle-row">
          <input
            type="checkbox"
            checked={form.autoSync}
            onChange={(e) => setForm({ ...form, autoSync: e.target.checked })}
          />
          <span>Sincronización automática</span>
        </label>
        {props.syncMessage ? <p className="hint">{props.syncMessage}</p> : null}
        <div className="modal-actions">
          <button className="text-btn" onClick={props.onExportAll}>Exportar .zip</button>
          <button className="text-btn" onClick={props.onClose}>Cerrar</button>
          <button
            className="text-btn"
            onClick={() => {
              props.onSave(form);
            }}
          >
            Sincronizar ahora
          </button>
          <button
            className="primary"
            onClick={() => {
              props.onSave(form);
            }}
          >
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

function ConflictModal(props: {
  conflicts: SyncConflict[];
  onKeepLocal: (conflict: SyncConflict) => void;
  onKeepRemote: (conflict: SyncConflict) => void;
  onKeepBoth: (conflict: SyncConflict) => void;
}) {
  const conflict = props.conflicts[0];
  return (
    <div className="overlay">
      <div className="modal">
        <h3>Conflicto en {conflict.title}</h3>
        <p className="settings-help">
          Esta nota cambió aquí y también en GitHub. Elige qué versión conservar. No se pierde nada en silencio.
        </p>
        <div className="conflict">
          <strong>Local</strong>
          <pre>{conflict.localBody.slice(0, 400)}</pre>
        </div>
        <div className="conflict">
          <strong>Remoto</strong>
          <pre>{conflict.remoteDeleted ? 'La nota se eliminó en GitHub.' : conflict.remoteBody.slice(0, 400)}</pre>
        </div>
        <div className="modal-actions">
          <button className="text-btn" onClick={() => props.onKeepBoth(conflict)}>Conservar ambas</button>
          <button className="text-btn" onClick={() => props.onKeepRemote(conflict)}>Quedarme con GitHub</button>
          <button className="primary" onClick={() => props.onKeepLocal(conflict)}>Quedarme con lo local</button>
        </div>
      </div>
    </div>
  );
}
