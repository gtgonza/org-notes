import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { Folder, Note, OrgNotesMetadata, SyncStatus } from '../types';
import {
  emptyDictionary,
  mergeDictionary,
  parseDictionary,
  type PersonalDictionary,
} from './dictionary';
import { resolveFirebaseConfig, type FirebaseConfig } from './firebaseConfig';
import {
  folderDocId,
  mergeWorkspaceState,
  notesEqual,
  noteToCloud,
  parseCloudFolder,
  parseCloudNote,
  parseCloudWorkspace,
  workspaceToCloud,
  type CloudFolder,
  type CloudNote,
  type CloudWorkspace,
} from './firestoreMerge';
import { metadataFromState } from './orgNotesMeta';

export const FIRESTORE_WRITE_DEBOUNCE_MS = 500;
export const FIRESTORE_STRUCTURAL_DEBOUNCE_MS = 220;
const BATCH_LIMIT = 400;
const MIGRATED_UID_KEY = 'org-notes-firebase-migrated-uid';
const APP_NAME = 'org-notes';

export interface CloudUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

export interface FirebaseSyncState {
  status: SyncStatus;
  message: string;
  configured: boolean;
  signedIn: boolean;
  user: CloudUser | null;
  online: boolean;
  pending: boolean;
}

export interface FirebaseSyncSnapshot {
  notes: Note[];
  folders: Folder[];
  metadata: OrgNotesMetadata;
  dictionary: PersonalDictionary;
  skipNoteIds: string[];
  activeNoteId: string | null;
}

export interface FirebaseSyncHost {
  preserveRemote?: (note: CloudNote) => Promise<void>;
  getSnapshot: () => FirebaseSyncSnapshot;
  applyRemote: (payload: {
    notes: Note[];
    folders: Folder[];
    metadata: OrgNotesMetadata;
    dictionary: PersonalDictionary;
  }) => Promise<void> | void;
  onState: (state: FirebaseSyncState) => void;
  isOnline?: () => boolean;
}

export function formatCloudStatus(state: FirebaseSyncState, surface: 'sidebar' | 'settings' = 'sidebar'): string {
  if (!state.configured || !state.signedIn) return 'Conectar nube';
  if (!state.online || state.status === 'offline') {
    return surface === 'settings' ? 'Sin conexión · se sincronizará al volver' : 'Sin conexión';
  }
  if (state.status === 'error') return state.message || 'Error al sincronizar';
  if (state.status === 'syncing' || state.pending) return 'Guardando…';
  return surface === 'settings' ? 'Conectado' : 'Al día';
}

export function cloudErrorMessage(error: unknown): string {
  const code = errorCode(error);
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (code.includes('permission-denied') || /permission/i.test(raw)) {
    return 'No hay permiso para sincronizar. Revisa las reglas de Firestore.';
  }
  if (code.includes('unauthenticated') || code.includes('auth/')) {
    return 'La sesión expiró. Vuelve a iniciar sesión.';
  }
  if (code.includes('unavailable') || code.includes('network')) {
    return 'Sin conexión';
  }
  return raw || 'Error al sincronizar';
}

export class FirebaseSyncEngine {
  private host: FirebaseSyncHost;
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;
  private user: User | null = null;
  private unsubscribers: Unsubscribe[] = [];
  private authUnsub: Unsubscribe | null = null;
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  private remoteNotes = new Map<string, CloudNote>();
  private remoteFolders = new Map<string, CloudFolder>();
  private remoteWorkspace: CloudWorkspace | null = null;
  private remoteDictionary: PersonalDictionary | null = null;
  private pendingNoteIds = new Set<string>();
  private pendingFolderPaths = new Set<string>();
  private pendingDictionary = false;
  private dirtyNoteIds = new Set<string>();
  private dirtyFolderPaths = new Set<string>();
  private paused = false;
  private applyingRemote = false;
  private mergingRemote = false;
  private queuedRemote = false;
  private migrating = false;
  private initialized = false;
  private session = 0;
  private writeStartedAt = 0;
  private started = false;
  private writing = false;
  private queuedWrite = false;
  private state: FirebaseSyncState;

  constructor(host: FirebaseSyncHost) {
    this.host = host;
    this.state = {
      status: 'idle',
      message: 'Conectar nube',
      configured: Boolean(resolveFirebaseConfig()),
      signedIn: false,
      user: null,
      online: this.online(),
      pending: false,
    };
  }

  getState(): FirebaseSyncState {
    return this.state;
  }

  isSignedIn(): boolean {
    return Boolean(this.user);
  }

  start(): void {
    this.started = true;
    this.emit();
    void this.boot();
  }

  stop(): void {
    this.started = false;
    this.session++;
    this.initialized = false;
    this.clearWriteTimer();
    this.stopListeners();
    this.authUnsub?.();
    this.authUnsub = null;
  }

  async reloadConfig(): Promise<void> {
    this.session++;
    this.initialized = false;
    this.clearWriteTimer();
    this.stopListeners();
    this.authUnsub?.();
    this.authUnsub = null;
    this.user = null;
    await this.teardownApp();
    if (this.started) await this.boot();
  }

  // The editor already knows which note changed. Avoid rebuilding and scanning
  // the entire workspace snapshot on every keystroke.
  notifyNoteEdit(id: string): void {
    this.dirtyNoteIds.add(id);
    this.scheduleWrite(FIRESTORE_WRITE_DEBOUNCE_MS);
  }

  notifyLocalChange(): void {
    this.markUnsentLocalEdits();
    this.scheduleWrite(FIRESTORE_WRITE_DEBOUNCE_MS);
  }

  notifyStructuralChange(): void {
    this.markUnsentLocalEdits();
    this.scheduleWrite(FIRESTORE_STRUCTURAL_DEBOUNCE_MS);
  }

  markMetadataDirty(): void {
    this.notifyStructuralChange();
  }

  notifyDictionaryChange(): void {
    this.scheduleWrite(FIRESTORE_STRUCTURAL_DEBOUNCE_MS);
  }

  pause(): void {
    this.paused = true;
    this.clearWriteTimer();
    this.refreshStatus();
  }

  resume(): void {
    this.paused = false;
    this.scheduleWrite(FIRESTORE_STRUCTURAL_DEBOUNCE_MS);
  }

  notifyOnline(): void {
    this.setState({ online: true });
    if (this.user && !this.initialized && !this.migrating) void this.handleUser(this.user);
    else if (this.user) this.scheduleWrite(FIRESTORE_STRUCTURAL_DEBOUNCE_MS);
    else this.refreshStatus();
  }

  notifyOffline(): void {
    this.setState({
      online: false,
      status: this.user ? 'offline' : this.state.status,
      message: this.user ? 'Sin conexión' : this.state.message,
    });
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.auth) await this.boot();
    if (!this.auth) throw new Error('Configura Firebase antes de iniciar sesión.');
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(this.auth, provider);
    } catch (error) {
      if (shouldFallbackToRedirect(error)) {
        await signInWithRedirect(this.auth, provider);
        return;
      }
      throw error;
    }
  }

  async signOutUser(): Promise<void> {
    if (!this.auth) return;
    this.stopListeners();
    await signOut(this.auth);
  }

  private async boot(): Promise<void> {
    const session = this.session;
    const config = resolveFirebaseConfig();
    this.setState({ configured: Boolean(config) });
    if (!config) {
      this.refreshStatus();
      return;
    }
    try {
      this.app = initFirebaseApp(config);
      this.auth = getAuth(this.app);
      this.db = initFirestore(this.app);
      await getRedirectResult(this.auth).catch(() => null);
      if (session !== this.session || !this.started) return;
      this.authUnsub = onAuthStateChanged(this.auth, (user) => {
        void this.handleUser(user);
      });
    } catch (error) {
      this.setState({ status: 'error', message: cloudErrorMessage(error), configured: true, pending: false });
    }
  }

  private async handleUser(user: User | null): Promise<void> {
    const session = ++this.session;
    this.clearWriteTimer();
    this.initialized = false;
    this.migrating = false;
    this.stopListeners();
    this.user = user;
    this.remoteNotes.clear();
    this.remoteFolders.clear();
    this.remoteWorkspace = null;
    this.remoteDictionary = null;
    this.pendingNoteIds.clear();
    this.pendingFolderPaths.clear();
    this.pendingDictionary = false;
    this.dirtyNoteIds.clear();
    this.dirtyFolderPaths.clear();
    if (!user || !this.db) {
      this.setState({
        signedIn: false,
        user: null,
        pending: false,
        status: 'idle',
        message: 'Conectar nube',
      });
      return;
    }

    this.setState({
      signedIn: true,
      user: { uid: user.uid, email: user.email, displayName: user.displayName },
      status: 'syncing',
      message: 'Guardando…',
      pending: true,
    });

    try {
      if (!this.online()) { this.notifyOffline(); return; }
      await this.migrateLocalWorkspace(user.uid,session);
      if (session !== this.session) return;
      this.initialized = true;
      this.listen(user.uid);
      if (this.dirtyNoteIds.size || this.dirtyFolderPaths.size) this.scheduleWrite(FIRESTORE_WRITE_DEBOUNCE_MS);
      this.refreshStatus();
    } catch (error) {
      if (session !== this.session) return;
      if (!this.online()) this.notifyOffline();
      else this.setWriteError(error);
    }
  }

  private listen(uid: string): void {
    if (!this.db) return;
    const notesUnsub = onSnapshot(
      collection(this.db, 'users', uid, 'notes'),
      { includeMetadataChanges: true },
      (snapshot) => {
        for (const change of snapshot.docChanges()) {
          if (change.doc.metadata.hasPendingWrites) {
            this.pendingNoteIds.add(change.doc.id);
            continue;
          }
          this.pendingNoteIds.delete(change.doc.id);
          if (change.type === 'removed') {
            this.remoteNotes.delete(change.doc.id);
            continue;
          }
          const parsed = parseCloudNote(change.doc.id, change.doc.data() as Record<string, unknown>);
          if (parsed) this.remoteNotes.set(parsed.id, parsed);
        }
        if (!snapshot.metadata.hasPendingWrites) this.pendingNoteIds.clear();
        void this.applyRemoteSnapshot();
        this.refreshStatus(snapshot.metadata.fromCache && !this.online());
      },
      (error) => {
        this.setWriteError(error);
      },
    );

    const foldersUnsub = onSnapshot(
      collection(this.db, 'users', uid, 'folders'),
      { includeMetadataChanges: true },
      (snapshot) => {
        for (const change of snapshot.docChanges()) {
          const parsed = parseCloudFolder(change.doc.id, change.doc.data() as Record<string, unknown>);
          if (change.doc.metadata.hasPendingWrites) {
            if (parsed) this.pendingFolderPaths.add(parsed.path);
            continue;
          }
          if (parsed) this.pendingFolderPaths.delete(parsed.path);
          if (change.type === 'removed') {
            if (parsed) this.remoteFolders.delete(parsed.path);
            continue;
          }
          if (parsed) this.remoteFolders.set(parsed.path, parsed);
        }
        if (!snapshot.metadata.hasPendingWrites) this.pendingFolderPaths.clear();
        void this.applyRemoteSnapshot();
      },
      (error) => {
        this.setWriteError(error);
      },
    );

    const workspaceUnsub = onSnapshot(
      doc(this.db, 'users', uid, 'meta', 'workspace'),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        this.remoteWorkspace = snapshot.exists()
          ? parseCloudWorkspace(snapshot.data() as Record<string, unknown>)
          : null;
        void this.applyRemoteSnapshot();
      },
      (error) => {
        this.setWriteError(error);
      },
    );

    const dictionaryUnsub = onSnapshot(
      doc(this.db, 'users', uid, 'settings', 'dictionary'),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) {
          this.pendingDictionary = true;
          return;
        }
        this.pendingDictionary = false;
        this.remoteDictionary = snapshot.exists()
          ? parseDictionary(snapshot.data() as Record<string, unknown>)
          : null;
        void this.applyRemoteSnapshot();
      },
      (error) => {
        this.setWriteError(error);
      },
    );

    this.unsubscribers.push(notesUnsub, foldersUnsub, workspaceUnsub, dictionaryUnsub);
  }

  private async migrateLocalWorkspace(uid: string, session: number): Promise<void> {
    if (!this.db) return;
    this.migrating = true;
    this.setState({ status: 'syncing', message: 'Guardando…', pending: true });
    try {
      const [noteSnap, folderSnap, workspaceSnap, dictionarySnap] = await Promise.all([
        getDocs(collection(this.db, 'users', uid, 'notes')),
        getDocs(collection(this.db, 'users', uid, 'folders')),
        getDoc(doc(this.db, 'users', uid, 'meta', 'workspace')),
        getDoc(doc(this.db, 'users', uid, 'settings', 'dictionary')),
      ]);
      if (session !== this.session) return;
      this.remoteWorkspace = workspaceSnap.exists()
        ? parseCloudWorkspace(workspaceSnap.data() as Record<string, unknown>)
        : null;
      this.remoteDictionary = dictionarySnap.exists()
        ? parseDictionary(dictionarySnap.data() as Record<string, unknown>)
        : null;
      const remoteNotes = noteSnap.docs
        .map((item) => parseCloudNote(item.id, item.data() as Record<string, unknown>))
        .filter((item): item is CloudNote => Boolean(item));
      const remoteFolders = folderSnap.docs
        .map((item) => parseCloudFolder(item.id, item.data() as Record<string, unknown>))
        .filter((item): item is CloudFolder => Boolean(item));

      for (const note of remoteNotes) this.remoteNotes.set(note.id, note);
      for (const folder of remoteFolders) this.remoteFolders.set(folder.path, folder);

      const snapshot = this.host.getSnapshot();
      const firstSync = loadMigratedUid() !== uid;
      const merged = mergeWorkspaceState(
        snapshot.notes,
        remoteNotes,
        snapshot.folders,
        remoteFolders,
        snapshot.metadata,
        this.remoteWorkspace,
        this.mergeContext(snapshot),
        { firstSync },
      );
      const dictionaryMerge = mergeDictionary(snapshot.dictionary ?? emptyDictionary(), this.remoteDictionary, { firstSync });

      await this.host.applyRemote({
        notes: merged.notes,
        folders: merged.folders,
        metadata: merged.metadata,
        dictionary: dictionaryMerge.dictionary,
      });
      if (session !== this.session) return;
      await this.commitUploads(
        uid,
        merged.noteUploads,
        merged.folderUploads,
        merged.uploadMetadata ? merged.metadata : null,
        dictionaryMerge.upload ? dictionaryMerge.dictionary : null,
      );
      if (session !== this.session) return;
      await this.clearCommittedDirty(merged.noteUploads, merged.folderUploads);
      if (session === this.session) saveMigratedUid(uid);
    } finally {
      if (session === this.session) {
        this.migrating = false;
        this.setState({ pending: this.hasPendingWork() });
      }
    }
  }

  private async applyRemoteSnapshot(): Promise<void> {
    if (!this.user || !this.initialized || this.migrating) return;
    if (this.mergingRemote) {
      this.queuedRemote = true;
      return;
    }
    this.mergingRemote = true;
    try {
      const snapshot = this.host.getSnapshot();
      const merged = mergeWorkspaceState(
        snapshot.notes,
        [...this.remoteNotes.values()],
        snapshot.folders,
        [...this.remoteFolders.values()],
        snapshot.metadata,
        this.remoteWorkspace,
        this.mergeContext(snapshot),
      );

      const notesChanged = !sameNotes(snapshot.notes, merged.notes);
      const foldersChanged = !sameFolders(snapshot.folders, merged.folders);
      const metadataChanged = snapshot.metadata.updated !== merged.metadata.updated
        || JSON.stringify(workspaceToCloud(snapshot.metadata)) !== JSON.stringify(workspaceToCloud(merged.metadata));
      const localDictionary = snapshot.dictionary ?? emptyDictionary();
      const dictionaryMerge = mergeDictionary(localDictionary, this.remoteDictionary);
      const dictionaryChanged = localDictionary.updated !== dictionaryMerge.dictionary.updated
        || JSON.stringify(localDictionary.words) !== JSON.stringify(dictionaryMerge.dictionary.words);

      if (notesChanged || foldersChanged || metadataChanged || dictionaryChanged) {
        this.applyingRemote = true;
        try {
          await this.host.applyRemote({
            notes: merged.notes,
            folders: merged.folders,
            metadata: merged.metadata,
            dictionary: dictionaryMerge.dictionary,
          });
        } finally {
          this.applyingRemote = false;
        }
      }

      if ((merged.noteUploads.length || merged.folderUploads.length || merged.uploadMetadata || dictionaryMerge.upload) && !this.paused) {
        this.scheduleWrite(FIRESTORE_STRUCTURAL_DEBOUNCE_MS);
      }
      this.refreshStatus();
    } catch (error) {
      this.setWriteError(error);
    } finally {
      this.mergingRemote = false;
      if (this.queuedRemote) {
        this.queuedRemote = false;
        void this.applyRemoteSnapshot();
      }
    }
  }

  private scheduleWrite(delayMs: number): void {
    // A user can keep typing while the previous remote update is being saved.
    // flushWrites checks applyingRemote again before committing the batch.
    if (!this.user) return;
    const online = this.online();
    const status = online ? 'syncing' : 'offline';
    const message = online ? 'Guardando…' : 'Sin conexión';
    if (!this.state.pending || this.state.status !== status || this.state.message !== message) {
      this.setState({ pending: true, status, message });
    }
    if (this.paused || !this.initialized) return;
    // Keep coalescing bursts, but upload during continuous writing too.
    const now = Date.now();
    if (this.writeTimer === null) this.writeStartedAt = now;
    else this.clearWriteTimer();
    const delay = Math.min(delayMs, Math.max(0,this.writeStartedAt + 3000 - now));
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      void this.flushWrites();
    }, delay);
  }

  private async flushWrites(): Promise<void> {
    if (!this.user || !this.db || this.paused || !this.initialized) return;
    const session = this.session;
    if (this.applyingRemote) {
      this.scheduleWrite(FIRESTORE_WRITE_DEBOUNCE_MS);
      return;
    }
    if (this.writing) {
      this.queuedWrite = true;
      return;
    }
    this.writing = true;
    this.setState({
      status: this.online() ? 'syncing' : 'offline',
      pending: true,
      message: this.online() ? 'Guardando…' : 'Sin conexión',
    });
    try {
      const snapshot = this.host.getSnapshot();
      const merged = mergeWorkspaceState(
        snapshot.notes,
        [...this.remoteNotes.values()],
        snapshot.folders,
        [...this.remoteFolders.values()],
        snapshot.metadata,
        this.remoteWorkspace,
        this.mergeContext(snapshot),
      );
      const dictionaryMerge = mergeDictionary(snapshot.dictionary ?? emptyDictionary(), this.remoteDictionary);
      // Typing then undoing before the debounce expires produces no upload.
      // Acknowledge that snapshot too, or its dirty flag blocks future edits.
      const unchanged: CloudNote[] = [];
      for (const n of snapshot.notes) {
        if (!this.dirtyNoteIds.has(n.id)) continue;
        const remote = this.remoteNotes.get(n.id);
        if (remote && notesEqual(n,remote)) unchanged.push(noteToCloud(n));
      }
      await this.commitUploads(
        this.user.uid,
        merged.noteUploads,
        merged.folderUploads,
        merged.uploadMetadata ? merged.metadata : null,
        dictionaryMerge.upload ? dictionaryMerge.dictionary : null,
      );
      if (session !== this.session) return;
      await this.clearCommittedDirty([...merged.noteUploads,...unchanged], merged.folderUploads);
      if (session !== this.session) return;
      this.markUnsentLocalEdits();
      this.setState({ pending: this.hasPendingWork() });
      this.refreshStatus();
    } catch (error) {
      if (session !== this.session) return;
      if (!this.online()) this.notifyOffline();
      else this.setWriteError(error);
    } finally {
      this.writing = false;
      if (this.queuedWrite) {
        this.queuedWrite = false;
        this.scheduleWrite(FIRESTORE_WRITE_DEBOUNCE_MS);
      } else {
        this.setState({ pending: this.hasPendingWork() });
        if (this.state.status !== 'error' && this.state.status !== 'offline') this.refreshStatus();
      }
    }
  }

  private async commitUploads(
    uid: string,
    notes: CloudNote[],
    folders: CloudFolder[],
    metadata: OrgNotesMetadata | null,
    dictionary: PersonalDictionary | null = null,
  ): Promise<void> {
    if (!this.db) return;
    const session = this.session;
    // Archive a divergent remote version before an upload replaces it.
    if (this.host.preserveRemote && notes.length) {
      const local = new Map(this.host.getSnapshot().notes.map(n=>[n.id,n]));
      for (const note of notes) {
        const remote = this.remoteNotes.get(note.id);
        if (remote && (remote.ink !== note.ink || remote.body !== note.body || remote.title !== note.title || remote.folder !== note.folder) &&
            remote.updated !== local.get(note.id)?.lastSyncedUpdated) {
          await this.host.preserveRemote(remote);
        }
      }
    }
    if (session !== this.session) return;
    const committedNoteIds = notes.map((note) => note.id);
    const committedFolderPaths = folders.map((folder) => folder.path);
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const note of notes) {
      this.pendingNoteIds.add(note.id);
      ops.push((batch) => {
        batch.set(doc(this.db!, 'users', uid, 'notes', note.id), note);
      });
    }
    for (const folder of folders) {
      this.pendingFolderPaths.add(folder.path);
      ops.push((batch) => {
        batch.set(doc(this.db!, 'users', uid, 'folders', folderDocId(folder.path)), folderToCloudDoc(folder));
      });
    }
    if (metadata) {
      ops.push((batch) => {
        batch.set(doc(this.db!, 'users', uid, 'meta', 'workspace'), workspaceToCloud(metadata));
      });
    }
    if (dictionary) {
      this.pendingDictionary = true;
      ops.push((batch) => {
        batch.set(doc(this.db!, 'users', uid, 'settings', 'dictionary'), {
          words: dictionary.words,
          updated: dictionary.updated,
        });
      });
    }

    try {
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(this.db);
        for (const op of ops.slice(i, i + BATCH_LIMIT)) op(batch);
        await batch.commit();
        if (session !== this.session) return;
      }
      for (const note of notes) {
        this.remoteNotes.set(note.id, note);
        this.pendingNoteIds.delete(note.id);
      }
      for (const folder of folders) {
        this.remoteFolders.set(folder.path, folder);
        this.pendingFolderPaths.delete(folder.path);
      }
      if (metadata) this.remoteWorkspace = workspaceToCloud(metadata);
      if (dictionary) {
        this.remoteDictionary = parseDictionary(dictionary);
        this.pendingDictionary = false;
      }
    } finally {
      if (session === this.session) {
        for (const id of committedNoteIds) this.pendingNoteIds.delete(id);
        for (const path of committedFolderPaths) this.pendingFolderPaths.delete(path);
        if (dictionary) this.pendingDictionary = false;
      }
    }
  }

  private async clearCommittedDirty(notes: CloudNote[], folders: CloudFolder[]): Promise<void> {
    if (!notes.length && !folders.length) return;
    const snapshot = this.host.getSnapshot();
    const committedNotes = new Map(notes.map((note) => [note.id, note]));
    const committedFolders = new Map(folders.map((folder) => [folder.path, folder]));
    let changed = false;

    const nextNotes = snapshot.notes.map((note) => {
      const committed = committedNotes.get(note.id);
      if (!committed) return note;
      if (note.updated !== committed.updated || note.ink !== committed.ink || note.body !== committed.body || note.title !== committed.title ||
          note.folder !== committed.folder || note.deleted !== committed.deleted || note.slug !== committed.slug) {
        return note;
      }
      this.dirtyNoteIds.delete(note.id);
      if (!note.dirty && note.lastSyncedUpdated === committed.updated) return note;
      changed = true;
      return {
        ...note,
        dirty: false,
        lastSyncedBody: committed.body,
        lastSyncedTitle: committed.title,
        lastSyncedUpdated: committed.updated,
      };
    });

    const nextFolders = snapshot.folders.map((folder) => {
      const committed = committedFolders.get(folder.path);
      if (!committed) return folder;
      if (folder.updated !== committed.updated || folder.deleted !== committed.deleted) return folder;
      if (!folder.dirty) return folder;
      changed = true;
      this.dirtyFolderPaths.delete(folder.path);
      return { ...folder, dirty: false };
    });

    if (!changed) return;
    this.applyingRemote = true;
    try {
      await this.host.applyRemote({
        notes: nextNotes,
        folders: nextFolders,
        metadata: snapshot.metadata,
        dictionary: snapshot.dictionary ?? emptyDictionary(),
      });
    } finally {
      this.applyingRemote = false;
    }
  }

  private mergeContext(snapshot: FirebaseSyncSnapshot) {
    return {
      skipNoteIds: snapshot.skipNoteIds,
      activeNoteId: snapshot.activeNoteId,
      pendingNoteIds: this.pendingNoteIds,
      pendingFolderPaths: this.pendingFolderPaths,
      dirtyNoteIds: this.dirtyNoteIds,
      dirtyFolderPaths: this.dirtyFolderPaths,
    };
  }

  private markUnsentLocalEdits(): void {
    const snapshot = this.host.getSnapshot();
    for (const note of snapshot.notes) {
      if (note.dirty) this.dirtyNoteIds.add(note.id);
    }
    for (const folder of snapshot.folders) {
      if (folder.dirty) this.dirtyFolderPaths.add(folder.path);
    }
  }

  private hasPendingWork(): boolean {
    return this.writeTimer !== null
      || this.writing
      || this.migrating
      || this.pendingNoteIds.size > 0
      || this.pendingFolderPaths.size > 0
      || this.pendingDictionary;
  }

  private refreshStatus(forceOffline = false): void {
    if (!this.state.configured || !this.user) {
      this.setState({
        status: 'idle',
        message: 'Conectar nube',
        signedIn: Boolean(this.user),
        online: this.online(),
        pending: false,
      });
      return;
    }
    if (forceOffline || !this.online()) {
      this.setState({ status: 'offline', message: 'Sin conexión', online: false, pending: this.hasPendingWork() });
      return;
    }
    if (this.state.status === 'error' && !this.hasPendingWork()) {
      this.setState({ pending: false, online: true });
      return;
    }
    if (this.hasPendingWork()) {
      this.setState({ status: 'syncing', message: 'Guardando…', online: true, pending: true });
      return;
    }
    this.setState({ status: 'synced', message: 'Al día', online: true, pending: false });
  }

  private setWriteError(error: unknown): void {
    this.pendingNoteIds.clear();
    this.pendingFolderPaths.clear();
    this.pendingDictionary = false;
    this.setState({
      status: 'error',
      message: cloudErrorMessage(error),
      pending: false,
      online: this.online(),
    });
  }

  private online(): boolean {
    return this.host.isOnline ? this.host.isOnline() : true;
  }

  private setState(patch: Partial<FirebaseSyncState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    this.host.onState(this.state);
  }

  private clearWriteTimer(): void {
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
    }
  }

  private stopListeners(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
  }

  private async teardownApp(): Promise<void> {
    const existing = getApps().find((app) => app.name === APP_NAME);
    if (existing) {
      try {
        await deleteApp(existing);
      } catch {
        // App may already be gone.
      }
    }
    this.app = null;
    this.auth = null;
    this.db = null;
  }
}

export function metadataFromCloudState(
  settings: { sectionColors: Record<string, string>; pinnedNotes: string[]; pinnedFolders: string[] },
  folders: Folder[],
  notes: Note[],
  updated: string,
): OrgNotesMetadata {
  return metadataFromState(settings, folders, notes, updated);
}

function initFirebaseApp(config: FirebaseConfig): FirebaseApp {
  const existing = getApps().find((app) => app.name === APP_NAME);
  if (existing) return existing;
  return initializeApp(config, APP_NAME);
}

function initFirestore(app: FirebaseApp): Firestore {
  try {
    if (typeof indexedDB === 'undefined') return getFirestore(app);
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    try {
      return getFirestore(app);
    } catch {
      return initializeFirestore(app, {});
    }
  }
}

function folderToCloudDoc(folder: CloudFolder): CloudFolder {
  return {
    path: folder.path,
    deleted: folder.deleted,
    updated: folder.updated,
  };
}

function shouldFallbackToRedirect(error: unknown): boolean {
  const code = errorCode(error);
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/web-storage-unsupported'
  );
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error && 'code' in error) return String((error as { code: string }).code);
  return '';
}

function sameNotes(a: Note[], b: Note[]): boolean {
  if (a.length !== b.length) return false;
  const map = new Map(a.map((note) => [note.id, note]));
  return b.every((note) => {
    const local = map.get(note.id);
    return Boolean(
      local &&
        local.ink === note.ink && local.blockIds === note.blockIds && local.body === note.body &&
        local.title === note.title &&
        local.folder === note.folder &&
        local.slug === note.slug &&
        local.deleted === note.deleted &&
        local.updated === note.updated &&
        local.dirty === note.dirty,
    );
  });
}

function sameFolders(a: Folder[], b: Folder[]): boolean {
  if (a.length !== b.length) return false;
  const map = new Map(a.map((folder) => [folder.path, folder]));
  return b.every((folder) => {
    const local = map.get(folder.path);
    return Boolean(
      local &&
        local.deleted === folder.deleted &&
        local.updated === folder.updated &&
        local.dirty === folder.dirty,
    );
  });
}

function loadMigratedUid(): string | null {
  try {
    return localStorage.getItem(MIGRATED_UID_KEY);
  } catch {
    return null;
  }
}

function saveMigratedUid(uid: string): void {
  try {
    localStorage.setItem(MIGRATED_UID_KEY, uid);
  } catch {
    // Ignore storage failures in private mode.
  }
}
