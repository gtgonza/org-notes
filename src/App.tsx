import { loadFolds, saveFolds } from './lib/foldCheckpoint';
import { NoteView } from './components/NoteView';
import { SwitcherModal, FolderModal } from './components/LibraryDialogs';
import { SettingsModal } from './components/SettingsModal';
import { parseRoute, noteHash, go, replaceNoteHash, isMod, type Route } from './lib/navigation';
import { useNotePersistence } from './useNotePersistence';
import { useCloudSync } from './useCloudSync';
import { usePreferences } from './usePreferences';
import { useFolderState } from './useFolderState';
import { Recovery } from './components/Recovery';
import { commitRecovery, keepVersion, reportStorageError } from './lib/db';
import { policy, restoreLibrary, type Library } from './lib/recovery';
import { ws } from './lib/backups';
import { runBackup } from './lib/runBackup';
import { restoreCheckpoint } from './lib/editRecovery';
import { useNoteProjection } from './useNoteProjection';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GlobalFold, Note } from './types';
import { deleteNoteRecord, getMeta, loadFolders, loadNotes, loadWorkspaceUpdated, saveFolders, saveNotes, saveWorkspaceUpdated, setMeta } from './lib/db';
import { starterFolders, starterNotes } from './lib/starter';
import { assignNoteSlugs, createNote, liveNotes, nowIso, touchNote } from './lib/notes';
import { CAPTURE_SAVED_TOAST, createCapturedNote } from './lib/capture';
import { homeHash, isLegacyInboxHash } from './lib/routes';
import { memoryAfterNavigation, rememberOpenNote, resolveOpenNote, type OpenNoteMemory } from './lib/openNote';
import { discardDraftNotes, draftsToDiscard, forgetDraft, isGhostBlankDraft, loadDraftState, notesToPersist, registerDraft, saveDraftState } from './lib/drafts';
import { duplicateNote, softDeleteNote } from './lib/noteActions';
import { dropFolderKeys, dropFolderList, expandFolderPath, remapFolderList, remapFolderRecord, toggleCollapsedPath, togglePinnedId } from './lib/sidebarPrefs';
import { noteHasTag } from './lib/tags';
import { searchNotes } from './lib/search';
import { computeBacklinks } from './lib/backlinks';
import { nextGlobalFold, toggleFoldedLine } from './lib/fold';
import { collectTodos, setDueDateOnLine, toggleTodoOnLine } from './lib/todos';
import { clampEditorFontSize } from './lib/fontSize';
import { resolveNote } from './lib/wikilinks';
import { restoreDeletedFolder, restoreDeletedNote, restoreFolderSettings, snapshotFolderDelete, snapshotNoteDelete, UNDO_DELETE_MS, undoToastLabel, type DeleteUndo } from './lib/undoDelete';
import { exportAllZip, exportNoteMarkdown } from './lib/export';
import { FirebaseSyncEngine } from './lib/firebaseSync';
import { clearSavedFirebaseConfig, parseFirebaseConfig, saveFirebaseConfig } from './lib/firebaseConfig';
import { createFolder, deleteFolder, ensureFolderPath, ensureFoldersFromNotes, folderIsEmpty, moveNoteToFolder, renameFolder, renamedFolderPath, upsertFolder } from './lib/folders';
import { replaceFolderPrefix } from './lib/paths';
import { folderName, liveFolderPaths } from './lib/folderUi';
import { browseSectionFromBreadcrumb } from './lib/sectionNav';
import { Sidebar } from './components/Sidebar';
import { PendientesView } from './components/Pendientes';
import { CaptureToast, UndoToast } from './components/Toast';
import { CaptureModal } from './components/CaptureModal';
import { addDictionaryWord, removeDictionaryWord, savePersonalDictionary, type PersonalDictionary } from './lib/dictionary';

export default function App() {
  const { notes, notesRef, setNotes, stageNote } = useNoteProjection();

  const [ready, setReady] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [folderDialog, setFolderDialog] = useState<{ mode: 'create' | 'rename'; parent?: string; path?: string } | null>(null);
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 860);
  const {settings,setSettings,settingsRef,dictionary,setDictionary,dictionaryRef} = usePreferences();
  const [route, setRoute] = useState<Route>(parseRoute);
  const [query, setQuery] = useState('');
  const [searchRequest,requestSearch]=useState(0);
  const searchClose=useRef<(()=>void)|null>(null);
  const clearSearch=useCallback(()=>setQuery(''),[]);
  const [tag, setTag] = useState<string | null>(null);
  const [folds, setFolds] = useState<Record<string, number[]>>({});
  const [globalFold, setGlobalFold] = useState<GlobalFold>('all');
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [recovery, showRecovery] = useState<string | null>(null);
  const [warning, warn] = useState('');
  const restoring = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureToast, setCaptureToast] = useState<{ id: string; slug: string } | null>(null);

  const [undo, setUndo] = useState<DeleteUndo | null>(null);

  const captureToastTimer = useRef<number | null>(null);
  const undoTimer = useRef<number | null>(null);
  const undoRef = useRef<DeleteUndo | null>(null);


  const currentIdRef = useRef<string | null>(null);
  const engineRef = useRef<FirebaseSyncEngine | null>(null);
  const applyingRemote = useRef(false);
  const metadataUpdatedRef = useRef(loadWorkspaceUpdated());
  const discardEmptyDraftsRef = useRef<(keepId?: string | null) => Promise<Note[]>>(async () => []);



  // The open note is pinned by its stable id. Its slug follows the title while typing,
  // so the route slug can lag behind; resolving by slug alone dropped the note (Backspace in the title).
  const openNoteRef = useRef<OpenNoteMemory | null>(null);
  const current = useMemo(() => {
    if (route.kind !== 'note') return null;
    return resolveOpenNote(notes, route.slug, openNoteRef.current) ?? null;
  }, [notes, route]);
  openNoteRef.current = route.kind === 'note' && current ? rememberOpenNote(openNoteRef.current, current) : null;
  currentIdRef.current = current?.id ?? null;
  const revealSearch=useCallback((lines:number[])=>{
    const id=currentIdRef.current;
    if(!id) return;
    setGlobalFold('all');
    setFolds(previous=>({...previous,[id]:lines}));
  },[]);

  useEffect(() => {
    if (route.kind !== 'note' || !current) return;
    const clean = current.slug || current.id;
    if (route.slug === clean && window.location.hash === noteHash(clean)) return;
    replaceNoteHash(clean);
    if (route.slug !== clean) setRoute({ kind: 'note', slug: clean });
  }, [current, route]);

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
  const openCount = useMemo(() => todos.filter(todo => !todo.done).length, [todos]);

  useEffect(() => {
    const redirectInbox = () => {
      if (!isLegacyInboxHash(window.location.hash)) return false;
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${homeHash()}`);
      return true;
    };
    redirectInbox();
    const onHash = () => {
      redirectInbox();
      const next = parseRoute();
      // Real navigation: the URL decides which note is open.
      openNoteRef.current = memoryAfterNavigation(notesRef.current, next.kind === 'note' ? next.slug : null);
      setRoute(next);
      const keep = next.kind === 'note'
        ? notesRef.current.find((note) => !note.deleted && (note.slug === next.slug || note.id === next.slug))?.id ?? null
        : null;
      void discardEmptyDraftsRef.current(keep);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);


  useEffect(() => {
    (async () => {
      let stored = await restoreCheckpoint(await loadNotes(), loadDraftState().touched, saveNotes);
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
      const savedFolds = await loadFolds();
      const draftState = loadDraftState();
      const leftover = [
        ...draftsToDiscard(stored, draftState),
        ...stored.filter((note) => isGhostBlankDraft(note)),
      ].filter((note, index, list) => list.findIndex((item) => item.id === note.id) === index);
      if (leftover.length) {
        let nextDrafts = draftState;
        for (const note of leftover) {
          nextDrafts = forgetDraft(nextDrafts, note.id);
          if (!note.githubSha && !note.lastSyncedUpdated) await deleteNoteRecord(note.id);
        }
        saveDraftState(nextDrafts);
        stored = discardDraftNotes(stored, leftover);
        await saveNotes(notesToPersist(stored, nextDrafts));
      }
      stored = assignNoteSlugs(stored);
      await saveNotes(notesToPersist(stored, loadDraftState()));
      setNotes(stored);
      setFolders(storedFolders);
      setFolds(savedFolds);
      setReady(true);
      if (!window.location.hash) {
        const last = stored.find((n) => n.id === settings.lastNoteId && !n.deleted);
        if (last && window.innerWidth > 860) go({ kind: 'note', slug: last.slug || last.id });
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
  const {folders,setFolders,foldersRef,persistFolders} = useFolderState(notifyStructuralChange);
  const persistDictionary = useCallback((next: PersonalDictionary) => {
    dictionaryRef.current = next;
    setDictionary(next);
    savePersonalDictionary(next);
    if (applyingRemote.current) return;
    engineRef.current?.notifyDictionaryChange();
  }, []);

  const addPersonalDictionaryWord = useCallback((word: string) => {
    const words = addDictionaryWord(dictionaryRef.current.words, word);
    if (words.join('\0') === dictionaryRef.current.words.join('\0')) return;
    persistDictionary({ words, updated: nowIso() });
  }, [persistDictionary]);

  const removePersonalDictionaryWord = useCallback((word: string) => {
    const words = removeDictionaryWord(dictionaryRef.current.words, word);
    if (words.join('\0') === dictionaryRef.current.words.join('\0')) return;
    persistDictionary({ words, updated: nowIso() });
  }, [persistDictionary]);

  const bumpWorkspaceMetadata = useCallback(() => {
    const stamp = nowIso();
    metadataUpdatedRef.current = stamp;
    saveWorkspaceUpdated(stamp);
    if (applyingRemote.current) return;
    engineRef.current?.markMetadataDirty();
  }, []);

  const {persist,persistNow,flushPendingSave,discardEmptyDrafts,leaveUntouchedDraft,updateInk,updateBody} = useNotePersistence({
    notesRef,setNotes,stageNote,engineRef,notifyLocalChange,notifyStructuralChange,setSettings,currentIdRef,
  });

  discardEmptyDraftsRef.current = discardEmptyDrafts;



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
    go({ kind: 'note', slug: note.slug || note.id });
  }, [discardEmptyDrafts]);

  const openOrCreate = useCallback(
    async (target: string) => {
      const notes = notesRef.current;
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
    [current?.folder, notesRef, openNote, persistNow],
  );


  const createBlank = useCallback(async (folder = '') => {
    const remaining = await discardEmptyDrafts();
    const created = createNote('Nueva nota', remaining, undefined, folder);
    saveDraftState(registerDraft(loadDraftState(), created.id));
    if (folder) await persistFolders(ensureFolderPath(folders, folder));
    await persistNow([...remaining, created]);
    setSettings((s) => ({
      ...s,
      selectedFolder: folder,
      collapsedFolders: folder ? s.collapsedFolders : expandFolderPath(s.collapsedFolders, ''),
    }));
    openNote(created);
  }, [discardEmptyDrafts, folders, openNote, persistFolders, persistNow]);

  const openQuickCapture = useCallback(() => {
    setSwitcherOpen(false);
    setCaptureOpen(true);
  }, []);

  const closeQuickCapture = useCallback(() => {
    setCaptureOpen(false);
  }, []);

  const saveQuickCapture = useCallback(async (text: string) => {
    const created = createCapturedNote(text, notesRef.current);
    if (!created) return;
    await persistNow([...notesRef.current, created], true);
    setCaptureOpen(false);
    setCaptureToast({ id: created.id, slug: created.slug || created.id });
    if (captureToastTimer.current) window.clearTimeout(captureToastTimer.current);
    captureToastTimer.current = window.setTimeout(() => {
      setCaptureToast(null);
      captureToastTimer.current = null;
    }, 3200);
  }, [persistNow]);

  const moveNote = useCallback(async (note: Note, folder: string) => {
    const moved = moveNoteToFolder(note, folder, notes);
    if (folder) await persistFolders(ensureFolderPath(folders, folder));
    await persistNow(notes.map((item) => (item.id === note.id ? moved : item)), true);
    setSettings((s) => ({ ...s, selectedFolder: folder }));
  }, [folders, notes, persistFolders, persistNow]);

  const openCloudSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const {syncStatus,syncMessage,cloudState} = useCloudSync(ready,{
    notesRef,setNotes,foldersRef,setFolders,settingsRef,setSettings,dictionaryRef,setDictionary,
    currentIdRef,metadataUpdatedRef,restoring,applyingRemote,engineRef,flushPendingSave,
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setSettingsOpen(false);
        setCaptureOpen(false);
        setFolderDialog(null);
        setDrawerOpen(false);
      }
      if (isMod(e) && e.key === '\\') {
        e.preventDefault();
        if (window.innerWidth <= 860) setDrawerOpen((open) => !open);
        else setSettings((s) => ({ ...s, sidebarCollapsed: !s.sidebarCollapsed }));
      }
      if (isMod(e) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        void leaveUntouchedDraft();
        setSwitcherOpen(true);
      }
      if (isMod(e) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        void leaveUntouchedDraft();
        setSwitcherOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [leaveUntouchedDraft]);

  const workspace = useCallback(() => ws({...settingsRef.current,words:dictionaryRef.current.words}),[]);
  const backup = useCallback(async (kind: 'Manual'|'Automático'|'Antes de restaurar') => {
    if (kind !== 'Automático') flushPendingSave();
    await runBackup({kind,policy:policy(),workspace:workspace()});
  },[workspace,flushPendingSave]);

  useEffect(()=>{
    if (!ready) return;
    const error = () => warn('Error de almacenamiento. Revisa el espacio disponible y exporta tus notas.');
    const tick = () => {
      if (restoring.current || document.hidden) return;
      void backup('Automático').catch(e=>warn(String(e)));
    };
    window.addEventListener('org-notes-storage-error',error);
    const start = window.setTimeout(tick,5000);
    const interval = window.setInterval(tick,60000);
    document.addEventListener('visibilitychange',tick);
    return ()=>{
      clearTimeout(start);
      clearInterval(interval);
      document.removeEventListener('visibilitychange',tick);
      window.removeEventListener('org-notes-storage-error',error);
    };
  },[ready,backup]);

  const recover = async (saved: Library | Note) => {
    if (applyingRemote.current || restoring.current) throw new Error('Espera a que termine la sincronización.');
    const all = 'notes' in saved;
    const initial = notesRef.current;
    const dirs = foldersRef.current;
    const existing = notesToPersist(initial,loadDraftState());
    const before = {...workspace(),notes:existing,folders:dirs};
    if (all) await backup('Antes de restaurar');
    else flushPendingSave();
    if (initial !== notesRef.current || dirs !== foldersRef.current || applyingRemote.current)
      throw new Error('La biblioteca cambió. Vuelve a revisar la versión.');
    const next = all ? restoreLibrary(before,saved) : {
      ...before,
      notes:assignNoteSlugs([...existing.filter(n=>n.id!==saved.id),saved]),
      folders:ensureFolderPath(dirs,saved.folder),
    };
    restoring.current = true;
    engineRef.current?.pause();
    try {
      await commitRecovery(existing,next.notes,next.folders,dirs);
      clearUndoTimer();
      undoRef.current = null;
      setUndo(null);
      setNotes(next.notes);
      setFolders(next.folders);
      foldersRef.current = next.folders;
      if (all) {
        saveDraftState({ids:[],touched:[]});
        setSettings(s=>({...s,pinnedNotes:next.pinnedNotes,pinnedFolders:next.pinnedFolders,
          sectionColors:next.sectionColors,lastNoteId:null,selectedFolder:''}));
        persistDictionary({words:next.words,updated:nowIso()});
        bumpWorkspaceMetadata();
        setFolds({});
        void saveFolds({}).catch(reportStorageError);
        go({kind:'home'});
      } else {
        saveDraftState(forgetDraft(loadDraftState(),saved.id));
        openNote(next.notes.find(n=>n.id===saved.id)!);
      }
      showRecovery(null);
    } finally {
      restoring.current = false;
      if (!undoRef.current) {
        engineRef.current?.resume();
        notifyStructuralChange();
      }
    }
  };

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
        onClearQuery={()=>{
          if(searchClose.current) {
            searchClose.current();
            setDrawerOpen(false);
          } else clearSearch();
        }}
        onOpenNote={note=>{if(query.trim() && note.id===current?.id) requestSearch(n=>n+1); openNote(note);}}
        sectionColors={settings.sectionColors}
        pinnedNotes={settings.pinnedNotes}
        pinnedFolders={settings.pinnedFolders}
        pinnedCollapsed={settings.pinnedCollapsed}
        drawerOpen={drawerOpen}
        onSelectFolder={(folder) => {
          void leaveUntouchedDraft();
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
          bumpWorkspaceMetadata();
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
          bumpWorkspaceMetadata();
        }}
        onTogglePinFolder={(path) => {
          setSettings((s) => ({ ...s, pinnedFolders: togglePinnedId(s.pinnedFolders, path) }));
          bumpWorkspaceMetadata();
        }}
        onSetSectionColor={(path, color) => {
          setSettings((s) => {
            const next = { ...s.sectionColors };
            if (!color) delete next[path];
            else next[path] = color;
            return { ...s, sectionColors: next };
          });
          bumpWorkspaceMetadata();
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
        onCapture={openQuickCapture}
        onSearch={() => {
          void leaveUntouchedDraft();
          setSwitcherOpen(true);
        }}
        onTodos={() => {
          void leaveUntouchedDraft();
          setDrawerOpen(false);
          go({ kind: 'todos', mode: 'lista' });
        }}
        onTheme={() => setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }))}
        onSettings={() => {
          void leaveUntouchedDraft();
          setSettingsOpen(true);
        }}
        onSync={() => {
          void leaveUntouchedDraft();
          openCloudSettings();
        }}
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
            searchClose={searchClose}
            searchText={query.trim()}
            searchRequest={searchRequest}
            onClearSearch={clearSearch}
            onRevealSearch={revealSearch}
            note={current}
            notes={notes}
            theme={settings.theme}
            editorFontSize={clampEditorFontSize(settings.editorFontSize)}
            folded={folds[current.id] ?? []}
            onRemapFolds={lines=>{
              const next={...folds,[current.id]:lines};
              setFolds(next);
              void saveFolds(next).catch(reportStorageError);
            }}
            globalFold={globalFold}
            backlinks={backlinks.get(current.id) ?? []}
            onTheme={(theme) => setSettings((s) => ({ ...s, theme }))}
            onEditorFontSize={(editorFontSize) => setSettings((s) => ({ ...s, editorFontSize: clampEditorFontSize(editorFontSize) }))}
            folders={liveFolderPaths(folders)}
            sectionColors={settings.sectionColors}
            dictionary={dictionary.words}
            onAddDictionaryWord={addPersonalDictionaryWord}
            onGoToSection={(folder) => {
              const next = browseSectionFromBreadcrumb(current, folder, settings);
              void leaveUntouchedDraft();
              setSettings((s) => ({
                ...s,
                selectedFolder: next.selectedFolder,
                collapsedFolders: next.collapsedFolders,
                sidebarCollapsed: next.sidebarCollapsed,
              }));
              if (next.revealSidebar && window.innerWidth <= 860) setDrawerOpen(true);
            }}
            onBack={() => {
              void leaveUntouchedDraft();
              go({ kind: 'home' });
            }}
            onMenu={() => setDrawerOpen(true)}
            onInk={(ink,layout) => updateInk(current.id, ink, layout)}
            onBody={(body) => updateBody(current, body)}
            onToggleFold={(line) => {
              const next = { ...folds, [current.id]: toggleFoldedLine(folds[current.id] ?? [], line) };
              setFolds(next);
              setGlobalFold('all');
              void saveFolds(next).catch(reportStorageError);
            }}
            onCycleFold={() => setGlobalFold((level) => nextGlobalFold(level))}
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
            onFormulaConflict={body=>{
              void keepVersion({...current,body,blockIds:undefined,updated:nowIso()},'Fórmula en conflicto').then(()=>{
                warn('La fórmula cambió en otro dispositivo. Tu borrador se guardó en el historial.');
              }).catch(reportStorageError);
            }}
            onRecovery={() => {flushPendingSave();showRecovery(current.id);}}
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

      <button className={`fab ${route.kind === 'note' || route.kind === 'todos' ? 'fab-over-note' : ''}`} onClick={openQuickCapture} aria-label="Captura rápida">+</button>

      {captureOpen && (
        <CaptureModal
          onClose={closeQuickCapture}
          onSave={(text) => void saveQuickCapture(text)}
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
              void leaveUntouchedDraft();
              setSettings((s) => ({ ...s, selectedFolder: item.path }));
              go({ kind: 'home' });
              return;
            }
            if (item.kind === 'todos') {
              void leaveUntouchedDraft();
              go({ kind: 'todos', mode: 'lista' });
              return;
            }
            if (item.kind === 'calendar') {
              void leaveUntouchedDraft();
              go({ kind: 'todos', mode: 'calendario' });
              return;
            }
            if (item.kind === 'capture') {
              openQuickCapture();
              return;
            }
            void (async () => {
              const remaining = await discardEmptyDrafts();
              const created = createNote(item.query || 'Nueva nota', remaining, undefined, current?.folder ?? settings.selectedFolder);
              await persistNow([...remaining, created]);
              openNote(created);
            })();
          }}
        />
      )}

      {warning && recovery === null && !undo && <div className="undo-toast" role="alert">
        <span>{warning}</span><button onClick={()=>warn('')}>Cerrar</button>
      </div>}
      {captureToast && !undo && !warning && (
        <CaptureToast
          message={CAPTURE_SAVED_TOAST}
          onOpen={() => {
            const note = notesRef.current.find((item) => item.id === captureToast.id && !item.deleted);
            setCaptureToast(null);
            if (note) openNote(note);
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

      {recovery !== null && <Recovery
        notes={notes}
        current={notes.find(n=>n.id===recovery && !n.deleted)}
        close={()=>showRecovery(null)}
        warning={warning}
        backup={()=>backup('Manual')}
        restore={recover}
        recover={async (old,original)=>{
          const latest = notesRef.current.find(n=>n.id===old.id);
          if (!latest || latest.updated!==original.updated || latest.body!==original.body)
            throw new Error('La nota cambió. Vuelve a abrir el historial.');
          await recover({...touchNote(latest,{body:old.body,title:old.title,folder:old.folder}),ink:old.ink,blockIds:old.blockIds});
        }}
      />}

      {settingsOpen && (
        <SettingsModal
          cloudState={cloudState}
          editorFontSize={clampEditorFontSize(settings.editorFontSize)}
          onEditorFontSize={(editorFontSize) => setSettings((s) => ({ ...s, editorFontSize: clampEditorFontSize(editorFontSize) }))}
          dictionary={dictionary.words}
          onAddDictionaryWord={addPersonalDictionaryWord}
          onRemoveDictionaryWord={removePersonalDictionaryWord}
          onClose={() => setSettingsOpen(false)}
          onSignIn={async () => {
            await engineRef.current?.signInWithGoogle();
          }}
          onSignOut={async () => {
            await engineRef.current?.signOutUser();
          }}
          onSaveConfig={async (configText) => {
            const parsed = parseFirebaseConfig(configText);
            if (!parsed) throw new Error('No se pudo leer la configuración de Firebase.');
            saveFirebaseConfig(parsed);
            await engineRef.current?.reloadConfig();
          }}
          onClearConfig={async () => {
            clearSavedFirebaseConfig();
            await engineRef.current?.reloadConfig();
          }}
          onRecovery={() => {flushPendingSave();setSettingsOpen(false);showRecovery('');}}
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
              bumpWorkspaceMetadata();
            }
            setFolderDialog(null);
          }}
        />
      )}

    </div>
  );
}
