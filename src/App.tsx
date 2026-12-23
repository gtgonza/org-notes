import { Recovery } from './components/Recovery';
import { commitRecovery, keepVersion, preserveChanges, reportStorageError } from './lib/db';
import { policy, restoreLibrary, type Library } from './lib/recovery';
import { ws } from './lib/backups';
import { runBackup } from './lib/runBackup';
import { checkpointEdits, restoreCheckpoint } from './lib/editRecovery';
import { useNoteProjection } from './useNoteProjection';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  Folder,
  GlobalFold,
  Note,
  SyncStatus,
  Theme,
} from './types';
import {
  deleteNoteRecord,
  getMeta,
  loadAppSettings,
  loadFolders,
  loadNotes,
  loadWorkspaceUpdated,
  saveAppSettings,
  saveFolders,
  saveNote,
  saveNotes,
  saveWorkspaceUpdated,
  setMeta,
} from './lib/db';
import { starterFolders, starterNotes } from './lib/starter';
import { assignNoteSlugs, createNote, liveNotes, nowIso, touchNote } from './lib/notes';
import { CAPTURE_SAVED_TOAST, createCapturedNote } from './lib/capture';
import { homeHash, isLegacyInboxHash } from './lib/routes';
import { memoryAfterNavigation, rememberOpenNote, resolveOpenNote, type OpenNoteMemory } from './lib/openNote';
import {
  discardDraftNotes,
  draftsToDiscard,
  forgetDraft,
  isGhostBlankDraft,
  loadDraftState,
  markDraftTouched,
  notesToPersist,
  registerDraft,
  saveDraftState,
  shouldIgnoreDraftEditorUpdate,
  shouldMarkDraftTouched,
  untouchedDraftIds,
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
import { foldStatusLabel, nextGlobalFold, toggleFoldedLine } from './lib/fold';
import { collectTodos, setDueDateOnLine, toggleTodoOnLine } from './lib/todos';
import { clampEditorFontSize } from './lib/fontSize';
import { resolveNote } from './lib/wikilinks';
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
import { exportAllZip, exportNoteMarkdown } from './lib/export';
import {
  FirebaseSyncEngine,
  formatCloudStatus,
  metadataFromCloudState,
  type FirebaseSyncState,
} from './lib/firebaseSync';
import {
  clearSavedFirebaseConfig,
  firebaseConfigSource,
  parseFirebaseConfig,
  resolveFirebaseConfig,
  saveFirebaseConfig,
  serializeFirebaseConfig,
} from './lib/firebaseConfig';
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
import { replaceFolderPrefix } from './lib/paths';
import { folderName, liveFolderPaths, sectionColor, sectionLabel } from './lib/folderUi';
import { browseSectionFromBreadcrumb } from './lib/sectionNav';
import { Sidebar } from './components/Sidebar';
import { SectionPicker } from './components/SectionPicker';
import { PendientesView, type PendientesMode } from './components/Pendientes';
import { CaptureToast, UndoToast } from './components/Toast';
import { CaptureModal } from './components/CaptureModal';
import { LiveEditor } from './components/LiveEditor';
import { FontSizeControl } from './components/FontSizeControl';
import { SpellcheckPanel } from './components/SpellcheckPanel';
import { TutorialModal } from './components/TutorialModal';
import { IconChevron, IconMenu, IconMore } from './components/Icons';
import {
  addDictionaryWord,
  loadPersonalDictionary,
  removeDictionaryWord,
  savePersonalDictionary,
  type PersonalDictionary,
} from './lib/dictionary';

type Route = { kind: 'home' } | { kind: 'note'; slug: string } | { kind: 'todos'; mode: PendientesMode };

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, '') || '/';
  if (hash.startsWith('/n/')) return { kind: 'note', slug: decodeURIComponent(hash.slice(3)) };
  if (hash === '/calendario' || hash === '/pendientes/calendario') return { kind: 'todos', mode: 'calendario' };
  if (hash === '/pendientes') return { kind: 'todos', mode: 'lista' };
  if (isLegacyInboxHash(hash) || isLegacyInboxHash(`#${hash}`)) return { kind: 'home' };
  return { kind: 'home' };
}

function noteHash(slug: string) {
  return `#/n/${encodeURIComponent(slug)}`;
}

function go(route: Route) {
  if (route.kind === 'note') window.location.hash = noteHash(route.slug);
  else if (route.kind === 'todos') window.location.hash = route.mode === 'calendario' ? '#/calendario' : '#/pendientes';
  else window.location.hash = '#/';
}

function replaceNoteHash(slug: string) {
  const next = noteHash(slug);
  if (window.location.hash === next) return;
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${next}`);
}

function isMod(e: KeyboardEvent) {
  return e.metaKey || e.ctrlKey;
}

export default function App() {
  const { notes, notesRef, setNotes } = useNoteProjection();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [ready, setReady] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [folderDialog, setFolderDialog] = useState<{ mode: 'create' | 'rename'; parent?: string; path?: string } | null>(null);
  const [narrow, setNarrow] = useState(() => window.innerWidth <= 860);
  const [route, setRoute] = useState<Route>(parseRoute);
  const [settings, setSettings] = useState<AppSettings>(loadAppSettings);
  const [dictionary, setDictionary] = useState<PersonalDictionary>(loadPersonalDictionary);
  const [query, setQuery] = useState('');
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
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState('Conectar nube');
  const [cloudState, setCloudState] = useState<FirebaseSyncState | null>(null);
  const [undo, setUndo] = useState<DeleteUndo | null>(null);
  const saveTimer = useRef<number | null>(null);
  const pendingSave = useRef<Note | null>(null);
  const firstPendingAt = useRef(0);
  const saving = useRef(new Map<string, Note>());
  const captureToastTimer = useRef<number | null>(null);
  const undoTimer = useRef<number | null>(null);
  const undoRef = useRef<DeleteUndo | null>(null);
  const foldersRef = useRef<Folder[]>([]);
  const settingsRef = useRef<AppSettings>(settings);
  const dictionaryRef = useRef<PersonalDictionary>(dictionary);
  const currentIdRef = useRef<string | null>(null);
  const engineRef = useRef<FirebaseSyncEngine | null>(null);
  const applyingRemote = useRef(false);
  const metadataUpdatedRef = useRef(loadWorkspaceUpdated());
  const discardEmptyDraftsRef = useRef<(keepId?: string | null) => Promise<Note[]>>(async () => []);
  foldersRef.current = folders;
  settingsRef.current = settings;
  dictionaryRef.current = dictionary;

  // The open note is pinned by its stable id. Its slug follows the title while typing,
  // so the route slug can lag behind; resolving by slug alone dropped the note (Backspace in the title).
  const openNoteRef = useRef<OpenNoteMemory | null>(null);
  const current = useMemo(() => {
    if (route.kind !== 'note') return null;
    return resolveOpenNote(notes, route.slug, openNoteRef.current) ?? null;
  }, [notes, route]);
  openNoteRef.current = route.kind === 'note' && current ? rememberOpenNote(openNoteRef.current, current) : null;
  currentIdRef.current = current?.id ?? null;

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
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.setProperty('--editor-font-size', `${clampEditorFontSize(settings.editorFontSize)}px`);
    saveAppSettings(settings);
  }, [settings]);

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
      const savedFolds = (await getMeta<Record<string, number[]>>('folds')) ?? {};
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

  const flushPendingSave = useCallback(() => {
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (pending && notesToPersist([pending], loadDraftState()).length) {
      const writes = saving.current;
      writes.set(pending.id, pending);
      void saveNote(pending).then(() => {
        if (writes.get(pending.id) === pending) writes.delete(pending.id);
      }).catch(reportStorageError);
    }
  }, []);

  const persist = useCallback((next: Note, typing = false) => {
    setNotes(notesRef.current.map(n => n.id === next.id ? next : n), typing);
    const drafts = loadDraftState();
    if (notesToPersist([next], drafts).length === 0) return;
    if (pendingSave.current && pendingSave.current.id !== next.id) flushPendingSave();
    const now = performance.now();
    if (!pendingSave.current) firstPendingAt.current = now;
    pendingSave.current = next;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    // Bound the unsaved window even when typing continuously.
    const delay = Math.min(180, Math.max(0, firstPendingAt.current + 1000 - now));
    saveTimer.current = window.setTimeout(flushPendingSave, delay);
    engineRef.current?.notifyNoteEdit(next.id);
  }, [setNotes, flushPendingSave, notesRef]);

  const persistNow = useCallback(async (nextNotes: Note[], structural = false, holdSync = false) => {
    preserveChanges(notesRef.current,nextNotes,'Organización');
    setNotes(nextNotes);
    const drafts = loadDraftState();
    const ephemeralIds = new Set(untouchedDraftIds(nextNotes, drafts));
    // This snapshot supersedes delayed writes, including moves and deletions.
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    pendingSave.current = null;
    await saveNotes(notesToPersist(nextNotes, drafts));
    for (const id of ephemeralIds) await deleteNoteRecord(id);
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
      if (!note.githubSha && !note.lastSyncedUpdated) await deleteNoteRecord(note.id);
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

  discardEmptyDraftsRef.current = discardEmptyDrafts;

  const leaveUntouchedDraft = useCallback(async () => {
    const currentId = currentIdRef.current;
    const next = await discardEmptyDrafts();
    if (currentId && !next.some((note) => note.id === currentId && !note.deleted)) {
      go({ kind: 'home' });
    }
    return next;
  }, [discardEmptyDrafts]);

  useEffect(() => {
    const onLeave = () => {
      flushPendingSave();
      const writes = saving.current;
      if (writes.size) {
        checkpointEdits(notesRef.current.filter(note => writes.get(note.id) === note));
      }
      void discardEmptyDrafts();
    };
    const onVisibility = () => {
      if (document.hidden) flushPendingSave();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [discardEmptyDrafts, flushPendingSave]);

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

  const updateBody = useCallback(
    (note: Note, body: string) => {
      // Empty fallback: when the title heading is erased, the title becomes '' (shown as 'Sin título') and the slug falls back to the note's stable id, instead of keeping a stale title.
      const drafts = loadDraftState();
      if (shouldIgnoreDraftEditorUpdate(note, body, drafts)) return;
      const touched = touchNote(note, { body, title: titleFromBody(body, '') });
      if (shouldMarkDraftTouched(note, body, drafts)) {
        saveDraftState(markDraftTouched(drafts, note.id));
      }
      if (touched.title === note.title) {
        persist(touched, true);
        return;
      }
      const previous = notesRef.current;
      const nextNotes = assignNoteSlugs(previous.map((item) => (item.id === touched.id ? touched : item)));
      const next = nextNotes.find((item) => item.id === touched.id) ?? touched;
      persist(next);
      if (nextNotes.some((item, index) => item.id !== next.id && item.slug !== previous[index].slug)) {
        setNotes(nextNotes);
        notifyLocalChange();
        void saveNotes(notesToPersist(nextNotes, loadDraftState()));
      }
    },
    [persist, notesRef, setNotes, notifyLocalChange],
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

  useEffect(() => {
    if (!ready) return;
    const engine = new FirebaseSyncEngine({
      preserveRemote: note => keepVersion(note,'Nube'),
      getSnapshot: () => {
        const drafts = loadDraftState();
        const skipNoteIds = untouchedDraftIds(notesRef.current, drafts);
        return {
          notes: notesToPersist(notesRef.current, drafts),
          folders: foldersRef.current,
          metadata: metadataFromCloudState(
            settingsRef.current,
            foldersRef.current,
            notesToPersist(notesRef.current, drafts),
            metadataUpdatedRef.current,
          ),
          dictionary: dictionaryRef.current,
          skipNoteIds,
          activeNoteId: currentIdRef.current,
        };
      },
      applyRemote: async (result) => {
        if (restoring.current) throw new Error('Restauración en curso');
        applyingRemote.current = true;
        try {
          const drafts = loadDraftState();
          const ephemeral = notesRef.current.filter((note) => untouchedDraftIds([note], drafts).includes(note.id));
          const remoteNotes = assignNoteSlugs([
            ...result.notes.filter((note) => !ephemeral.some((draft) => draft.id === note.id)),
            ...ephemeral,
          ]);
          flushPendingSave();
          preserveChanges(notesRef.current,remoteNotes,'Antes de sincronizar');
          setNotes(remoteNotes);
          await saveNotes(notesToPersist(remoteNotes, drafts));
          setFolders(result.folders);
          foldersRef.current = result.folders;
          await saveFolders(result.folders);
          metadataUpdatedRef.current = result.metadata.updated;
          saveWorkspaceUpdated(result.metadata.updated);
          setSettings((current) => ({
            ...current,
            sectionColors: result.metadata.sectionColors,
            pinnedNotes: result.metadata.pinnedNotes,
            pinnedFolders: result.metadata.pinnedFolders,
          }));
          dictionaryRef.current = result.dictionary;
          setDictionary(result.dictionary);
          savePersonalDictionary(result.dictionary);
        } finally {
          applyingRemote.current = false;
        }
      },
      onState: (state) => {
        setCloudState(state);
        setSyncStatus(state.status);
        setSyncMessage(formatCloudStatus(state, 'sidebar'));
      },
      isOnline: () => navigator.onLine,
    });
    engineRef.current = engine;
    engine.start();

    const onOnline = () => engine.notifyOnline();
    const onOffline = () => engine.notifyOffline();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) engine.notifyOffline();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      engine.stop();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [ready]);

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
        void setMeta('folds',{}).catch(reportStorageError);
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
        onOpenNote={openNote}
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
            note={current}
            notes={notes}
            theme={settings.theme}
            editorFontSize={clampEditorFontSize(settings.editorFontSize)}
            folded={folds[current.id] ?? []}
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
            onBody={(body) => updateBody(current, body)}
            onToggleFold={(line) => {
              const next = { ...folds, [current.id]: toggleFoldedLine(folds[current.id] ?? [], line) };
              setFolds(next);
              setGlobalFold('all');
              void setMeta('folds', next);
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
              void keepVersion({...current,body,updated:nowIso()},'Fórmula en conflicto').then(()=>{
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
          await recover(touchNote(latest,{body:old.body,title:old.title,folder:old.folder}));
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

function NoteView(props: {
  note: Note;
  notes: Note[];
  folders: string[];
  sectionColors: Record<string, string>;
  dictionary: string[];
  onAddDictionaryWord: (word: string) => void;
  theme: Theme;
  editorFontSize: number;
  folded: number[];
  globalFold: GlobalFold;
  backlinks: { fromId: string; fromTitle: string; snippet: string }[];
  onTheme: (theme: Theme) => void;
  onEditorFontSize: (size: number) => void;
  onGoToSection: (folder: string) => void;
  onBack: () => void;
  onMenu: () => void;
  onBody: (body: string) => void;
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
            key={note.id}
            body={note.body}
            onFormulaConflict={props.onFormulaConflict}
            notes={props.notes}
            sectionColors={props.sectionColors}
            folded={props.folded}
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
  cloudState: FirebaseSyncState | null;
  editorFontSize: number;
  onEditorFontSize: (size: number) => void;
  dictionary: string[];
  onAddDictionaryWord: (word: string) => void;
  onRemoveDictionaryWord: (word: string) => void;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveConfig: (configText: string) => Promise<void>;
  onClearConfig: () => Promise<void>;
  onRecovery: () => void;
  onExportAll: () => void;
}) {
  const configured = Boolean(resolveFirebaseConfig());
  const source = firebaseConfigSource();
  const [configOpen, setConfigOpen] = useState(!configured);
  const [configText, setConfigText] = useState(() => {
    const current = resolveFirebaseConfig();
    return current ? serializeFirebaseConfig(current) : '';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signedIn = Boolean(props.cloudState?.signedIn);
  const status = props.cloudState ? formatCloudStatus(props.cloudState, 'settings') : 'Conectar nube';
  const [dictionaryDraft, setDictionaryDraft] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Sincronización en la nube (Firebase)</h3>
        <p className="settings-help">
          Las notas siguen viviendo primero en este navegador. Con Google y Firebase se sincronizan
          al instante entre Windows, Mac y iPhone, también sin conexión. Si la misma nota cambia
          en dos sitios, gana la edición más reciente.
        </p>

        {!configured && (
          <p className="hint">Pega tu <code>firebaseConfig</code> en Configuración de Firebase para conectar la nube.</p>
        )}

        {configured && !signedIn && (
          <div className="cloud-panel">
            <p className="settings-help">Inicia sesión con Google para sincronizar notas, secciones y Destacadas en todos tus dispositivos.</p>
            <button className="primary google-signin" disabled={busy} onClick={() => void run(props.onSignIn)}>
              Iniciar sesión con Google
            </button>
          </div>
        )}

        {configured && signedIn && (
          <div className="cloud-panel">
            <p className="cloud-account">
              <strong>{props.cloudState?.user?.displayName || 'Cuenta de Google'}</strong>
              {props.cloudState?.user?.email ? <span>{props.cloudState.user.email}</span> : null}
            </p>
            <p className={`cloud-status ${props.cloudState?.status ?? ''}`}>{status}</p>
            <button className="text-btn" disabled={busy} onClick={() => void run(props.onSignOut)}>
              Cerrar sesión
            </button>
          </div>
        )}

        {error ? <p className="hint cloud-error">{error}</p> : null}

        <section className="font-size-settings">
          <FontSizeControl value={props.editorFontSize} onChange={props.onEditorFontSize} />
          <p className="settings-help">El tamaño se guarda en este dispositivo, así el escritorio y el iPhone pueden usar medidas distintas.</p>
        </section>

        <section className="dictionary-settings">
          <h3>Diccionario personal</h3>
          <p className="settings-help">
            Las palabras y siglas de esta lista no se marcan en Ortografía. Se guardan en este
            dispositivo y se sincronizan con tu cuenta.
          </p>
          {props.dictionary.length > 0 ? (
            <ul className="dictionary-pills">
              {props.dictionary.map((word) => (
                <li key={word} className="dictionary-pill">
                  <span>{word}</span>
                  <button
                    type="button"
                    className="dictionary-pill-remove"
                    aria-label={`Quitar ${word} del diccionario`}
                    onClick={() => props.onRemoveDictionaryWord(word)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">Todavía no hay palabras guardadas.</p>
          )}
          <form
            className="dictionary-add"
            onSubmit={(event) => {
              event.preventDefault();
              const word = dictionaryDraft.trim();
              if (!word) return;
              props.onAddDictionaryWord(word);
              setDictionaryDraft('');
            }}
          >
            <input
              className="field"
              value={dictionaryDraft}
              onChange={(event) => setDictionaryDraft(event.target.value)}
              placeholder="Agregar una palabra o sigla"
              aria-label="Agregar una palabra o sigla"
              maxLength={40}
            />
            <button className="text-btn" type="submit" disabled={!dictionaryDraft.trim()}>
              Agregar
            </button>
          </form>
        </section>

        <button
          className="config-toggle"
          type="button"
          aria-expanded={configOpen}
          onClick={() => setConfigOpen((open) => !open)}
        >
          Configuración de Firebase
        </button>
        {configOpen && (
          <div className="settings-form">
            {configured ? (
              <p className="hint">
                {source === 'saved'
                  ? 'Hay una configuración guardada en este dispositivo.'
                  : 'Firebase ya está configurado en la app.'}
              </p>
            ) : (
              <p className="hint">Pega el JSON o el fragmento <code>const firebaseConfig = {'{ ... }'}</code> de Firebase Console.</p>
            )}
            <textarea
              className="field config-input"
              value={configText}
              onChange={(e) => setConfigText(e.target.value)}
              placeholder={'{\n  "apiKey": "...",\n  "authDomain": "...",\n  "projectId": "...",\n  "appId": "..."\n}'}
              spellCheck={false}
            />
            <div className="config-actions">
              <button
                className="text-btn"
                disabled={busy || !configText.trim()}
                onClick={() => void run(async () => {
                  await props.onSaveConfig(configText);
                  setConfigText(serializeFirebaseConfig(parseFirebaseConfig(configText)!));
                })}
              >
                Guardar configuración
              </button>
              <button
                className="text-btn"
                disabled={busy || source !== 'saved'}
                onClick={() => void run(async () => {
                  await props.onClearConfig();
                  const next = resolveFirebaseConfig();
                  setConfigText(next ? serializeFirebaseConfig(next) : '');
                })}
              >
                Borrar configuración
              </button>
            </div>
          </div>
        )}

        <div className="modal-actions">
          <button className="text-btn" onClick={props.onRecovery}>Papelera y respaldos</button>
          <button className="text-btn" onClick={props.onExportAll}>Exportar .zip</button>
          <button className="text-btn" onClick={props.onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
