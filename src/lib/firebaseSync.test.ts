import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Folder, Note, OrgNotesMetadata } from '../types';
import type { CloudNote } from './firestoreMerge';

type DocData = Record<string, unknown>;

interface FakeDoc {
  id: string;
  data: DocData;
}

interface SnapshotListener {
  path: string;
  next: (snapshot: FakeSnapshot) => void;
  error?: (error: Error) => void;
}

interface FakeSnapshot {
  metadata: { hasPendingWrites: boolean; fromCache: boolean };
  docChanges: () => Array<{
    type: 'added' | 'modified' | 'removed';
    doc: {
      id: string;
      metadata: { hasPendingWrites: boolean };
      data: () => DocData;
    };
  }>;
  exists: () => boolean;
  data: () => DocData | undefined;
}

const fake = vi.hoisted(() => {
  const notes = new Map<string, FakeDoc>();
  const folders = new Map<string, FakeDoc>();
  let workspace: DocData | null = null;
  let dictionary: DocData | null = null;
  const listeners: SnapshotListener[] = [];
  const apps: Array<{ name: string }> = [];
  let authCallback: ((user: { uid: string; email: string | null; displayName: string | null } | null) => void) | null = null;
  let commitImpl: (() => Promise<void>) | null = null;
  let commitCount = 0;
  let snapshotError: Error | null = null;

  function collectionPath(segments: string[]): string {
    return segments.join('/');
  }

  function emit(path: string): void {
    for (const listener of listeners.filter((item) => item.path === path || path.startsWith(`${item.path}/`))) {
      if (snapshotError && listener.error) {
        listener.error(snapshotError);
        continue;
      }
      listener.next(buildSnapshot(listener.path));
    }
  }

  function docsFor(path: string): FakeDoc[] {
    if (path.endsWith('/notes')) return [...notes.values()];
    if (path.endsWith('/folders')) return [...folders.values()];
    return [];
  }

  function buildSnapshot(path: string): FakeSnapshot {
    if (path.endsWith('/meta/workspace')) {
      return {
        metadata: { hasPendingWrites: false, fromCache: false },
        docChanges: () => [],
        exists: () => workspace != null,
        data: () => workspace ?? undefined,
      };
    }
    if (path.endsWith('/settings/dictionary')) {
      return {
        metadata: { hasPendingWrites: false, fromCache: false },
        docChanges: () => [],
        exists: () => dictionary != null,
        data: () => dictionary ?? undefined,
      };
    }
    const docs = docsFor(path);
    return {
      metadata: { hasPendingWrites: false, fromCache: false },
      docChanges: () =>
        docs.map((item) => ({
          type: 'modified' as const,
          doc: {
            id: item.id,
            metadata: { hasPendingWrites: false },
            data: () => item.data,
          },
        })),
      exists: () => docs.length > 0,
      data: () => undefined,
    };
  }

  return {
    notes,
    folders,
    get workspace() {
      return workspace;
    },
    set workspace(value: DocData | null) {
      workspace = value;
    },
    get dictionary() {
      return dictionary;
    },
    set dictionary(value: DocData | null) {
      dictionary = value;
    },
    listeners,
    apps,
    get authCallback() {
      return authCallback;
    },
    set authCallback(value: typeof authCallback) {
      authCallback = value;
    },
    get commitImpl() {
      return commitImpl;
    },
    set commitImpl(value: (() => Promise<void>) | null) {
      commitImpl = value;
    },
    get commitCount() {
      return commitCount;
    },
    set commitCount(value: number) {
      commitCount = value;
    },
    get snapshotError() {
      return snapshotError;
    },
    set snapshotError(value: Error | null) {
      snapshotError = value;
    },
    collectionPath,
    emit,
    buildSnapshot,
    reset() {
      notes.clear();
      folders.clear();
      workspace = null;
      dictionary = null;
      listeners.length = 0;
      apps.length = 0;
      authCallback = null;
      commitImpl = null;
      commitCount = 0;
      snapshotError = null;
    },
  };
});

vi.mock('firebase/app', () => ({
  initializeApp: (_config: unknown, name: string) => {
    const app = { name };
    fake.apps.push(app);
    return app;
  },
  getApps: () => fake.apps,
  deleteApp: async (app: { name: string }) => {
    const index = fake.apps.findIndex((item) => item.name === app.name);
    if (index >= 0) fake.apps.splice(index, 1);
  },
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    setCustomParameters(): void {}
  },
  getAuth: () => ({}),
  getRedirectResult: async () => null,
  onAuthStateChanged: (_auth: unknown, callback: (user: null) => void) => {
    fake.authCallback = callback as typeof fake.authCallback;
    callback(null);
    return () => {
      fake.authCallback = null;
    };
  },
  signInWithPopup: async () => undefined,
  signInWithRedirect: async () => undefined,
  signOut: async () => {
    fake.authCallback?.(null);
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segments: string[]) => ({ path: fake.collectionPath(segments), id: segments.at(-1) }),
  doc: (_db: unknown, ...segments: string[]) => ({ path: fake.collectionPath(segments), id: segments.at(-1) }),
  getDocs: async (ref: { path: string }) => ({
    docs: (ref.path.endsWith('/notes') ? [...fake.notes.values()] : [...fake.folders.values()]).map((item) => ({
      id: item.id,
      data: () => item.data,
    })),
  }),
  getDoc: async (ref: { path: string }) => ({
    exists: () => {
      if (ref.path.endsWith('/meta/workspace')) return fake.workspace != null;
      if (ref.path.endsWith('/settings/dictionary')) return fake.dictionary != null;
      return false;
    },
    data: () => {
      if (ref.path.endsWith('/settings/dictionary')) return fake.dictionary ?? undefined;
      return fake.workspace ?? undefined;
    },
  }),
  getFirestore: () => ({}),
  initializeFirestore: () => ({}),
  persistentLocalCache: () => ({}),
  persistentMultipleTabManager: () => ({}),
  onSnapshot: (
    ref: { path: string },
    _options: unknown,
    next: (snapshot: FakeSnapshot) => void,
    error?: (err: Error) => void,
  ) => {
    const listener = { path: ref.path, next, error };
    fake.listeners.push(listener);
    next(fake.buildSnapshot(ref.path));
    return () => {
      const index = fake.listeners.indexOf(listener);
      if (index >= 0) fake.listeners.splice(index, 1);
    };
  },
  writeBatch: () => {
    const ops: Array<{ path: string; data: DocData }> = [];
    return {
      set(ref: { path: string }, data: DocData) {
        ops.push({ path: ref.path, data });
      },
      async commit() {
        fake.commitCount += 1;
        if (fake.commitImpl) await fake.commitImpl();
        for (const op of ops) {
          if (op.path.includes('/notes/')) {
            const id = op.path.split('/').at(-1) ?? '';
            fake.notes.set(id, { id, data: op.data });
            fake.emit(op.path.split('/').slice(0, -1).join('/'));
          } else if (op.path.includes('/folders/')) {
            const id = op.path.split('/').at(-1) ?? '';
            fake.folders.set(id, { id, data: op.data });
            fake.emit(op.path.split('/').slice(0, -1).join('/'));
          } else if (op.path.endsWith('/meta/workspace')) {
            fake.workspace = op.data;
            fake.emit(op.path);
          } else if (op.path.endsWith('/settings/dictionary')) {
            fake.dictionary = op.data;
            fake.emit(op.path);
          }
        }
      },
    };
  },
}));

import {
  FIRESTORE_WRITE_DEBOUNCE_MS,
  FirebaseSyncEngine,
  cloudErrorMessage,
  formatCloudStatus,
  type FirebaseSyncHost,
  type FirebaseSyncSnapshot,
  type FirebaseSyncState,
} from './firebaseSync';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: null,
    lastSyncedBody: partial.body,
    lastSyncedTitle: partial.title,
    lastSyncedUpdated: '2026-01-01T00:00:00.000Z',
    lastSyncedPath: `${partial.slug ?? partial.id}.md`,
    ...partial,
  };
}

function folder(path: string, partial: Partial<Folder> = {}): Folder {
  return {
    path,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: null,
    ...partial,
  };
}

function metadata(partial: Partial<OrgNotesMetadata> = {}): OrgNotesMetadata {
  return {
    version: 1,
    updated: '2026-01-01T00:00:00.000Z',
    sectionColors: {},
    pinnedNotes: [],
    pinnedFolders: [],
    emptyFolders: [],
    ...partial,
  };
}

function createHost(initial?: Partial<FirebaseSyncSnapshot>): {
  host: FirebaseSyncHost;
  snapshot: FirebaseSyncSnapshot;
  states: FirebaseSyncState[];
} {
  const snapshot: FirebaseSyncSnapshot = {
    notes: initial?.notes ?? [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n' })],
    folders: initial?.folders ?? [folder('')].filter((item) => item.path),
    metadata: initial?.metadata ?? metadata(),
    dictionary: initial?.dictionary ?? { words: [], updated: '' },
    skipNoteIds: initial?.skipNoteIds ?? [],
    activeNoteId: initial?.activeNoteId ?? 'inbox',
  };
  const states: FirebaseSyncState[] = [];
  const host: FirebaseSyncHost = {
    getSnapshot: () => snapshot,
    applyRemote: (payload) => {
      snapshot.notes = payload.notes;
      snapshot.folders = payload.folders;
      snapshot.metadata = payload.metadata;
      snapshot.dictionary = payload.dictionary;
    },
    onState: (state) => {
      states.push(state);
    },
    isOnline: () => true,
  };
  return { host, snapshot, states };
}

async function signIn(engine: FirebaseSyncEngine, uid = 'user-1'): Promise<void> {
  engine.start();
  await vi.waitFor(() => {
    expect(fake.authCallback).toBeTypeOf('function');
  });
  fake.authCallback?.({ uid, email: 'gonza@example.com', displayName: 'Gonza' });
  await vi.waitFor(() => {
    expect(engine.getState().signedIn).toBe(true);
    expect(engine.getState().pending).toBe(false);
    expect(engine.getState().status).toBe('synced');
  });
}

function remoteNote(partial: Partial<CloudNote> & Pick<CloudNote, 'id'>): CloudNote {
  return {
    slug: partial.slug ?? partial.id,
    title: partial.title ?? partial.id,
    body: partial.body ?? `# ${partial.id}\n`,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    ...partial,
  };
}

describe('formatCloudStatus', () => {
  const base: FirebaseSyncState = {
    status: 'synced',
    message: 'Al día',
    configured: true,
    signedIn: true,
    user: { uid: 'u', email: null, displayName: null },
    online: true,
    pending: false,
  };

  it('shows a calm idle label and a brief saving label', () => {
    expect(formatCloudStatus(base, 'sidebar')).toBe('Al día');
    expect(formatCloudStatus(base, 'settings')).toBe('Conectado');
    expect(formatCloudStatus({ ...base, status: 'syncing', pending: true }, 'sidebar')).toBe('Guardando…');
    expect(formatCloudStatus({ ...base, online: false, status: 'offline' }, 'sidebar')).toBe('Sin conexión');
    expect(formatCloudStatus({ ...base, status: 'error', message: 'No hay permiso para sincronizar. Revisa las reglas de Firestore.' }, 'settings'))
      .toContain('permiso');
  });
});

describe('cloudErrorMessage', () => {
  it('turns permission failures into a clear Spanish error', () => {
    expect(cloudErrorMessage({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }))
      .toBe('No hay permiso para sincronizar. Revisa las reglas de Firestore.');
  });
});

describe('FirebaseSyncEngine realtime sync', () => {
  beforeEach(() => {
    fake.reset();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the server before uploading after an offline startup and reconnects listeners', async()=>{
    const {host,snapshot}=createHost();
    let online=false;
    host.isOnline=()=>online;
    const engine=new FirebaseSyncEngine(host);
    engine.start();
    await vi.waitFor(()=>expect(fake.authCallback).toBeTypeOf('function'));
    fake.authCallback?.({uid:'user-1',email:null,displayName:null});
    await vi.waitFor(()=>expect(engine.getState().status).toBe('offline'));
    const remote=(body:string,date:string)=>{
      fake.notes.set('inbox',{id:'inbox',data:{...remoteNote({id:'inbox',body,updated:date})}});
    };
    remote('nube','2027-01-01T00:00:00Z');
    expect(fake.commitCount).toBe(0);
    online=true;
    engine.notifyOnline();
    await vi.waitFor(()=>expect(snapshot.notes[0].body).toBe('nube'));
    remote('posterior','2027-01-02T00:00:00Z');
    fake.emit('users/user-1/notes');
    await vi.waitFor(()=>expect(snapshot.notes[0].body).toBe('posterior'));
    engine.stop();
  });

  it('does not let an old acknowledgement clear edits while the batch is in flight',async()=>{
    const {host,snapshot}=createHost();
    const engine=new FirebaseSyncEngine(host);
    await signIn(engine);
    let release!:()=>void;
    fake.commitImpl=()=>new Promise(resolve=>{release=resolve;});
    const edit=(body:string)=>{
      snapshot.notes=[{...snapshot.notes[0],body,dirty:true,updated:'2027-01-02T00:00:00Z'}];
      engine.notifyNoteEdit('inbox');
    };
    edit('primero');
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'),{timeout:2000});
    edit('último');
    fake.commitImpl=null;
    release();
    await vi.waitFor(()=>expect(fake.notes.get('inbox')?.data.body).toBe('último'),{timeout:2500});
    expect(snapshot.notes[0].body).toBe('último');
    engine.stop();
  });

  it('accepts later remote edits after undoing back to the synced body',async()=>{
    const {host,snapshot}=createHost();
    const engine=new FirebaseSyncEngine(host);
    await signIn(engine);
    const original=snapshot.notes[0];
    snapshot.notes=[{...original,dirty:true,body:'transitorio'}];
    engine.notifyNoteEdit('inbox');
    snapshot.notes=[{...original,dirty:true,updated:'2027-01-01T00:00:00Z'}];
    engine.notifyNoteEdit('inbox');
    await vi.waitFor(()=>expect(snapshot.notes[0].dirty).toBe(false),{timeout:2000});
    fake.notes.set('inbox',{id:'inbox',data:{...remoteNote({id:'inbox',body:'nuevo',updated:'2027-01-02T00:00:00Z'})}});
    fake.emit('users/user-1/notes');
    await vi.waitFor(()=>expect(snapshot.notes[0].body).toBe('nuevo'));
    engine.stop();
  });

  it('uploads without waiting indefinitely for a typing pause',async()=>{
    const {host,snapshot}=createHost();
    const engine=new FirebaseSyncEngine(host);
    await signIn(engine);
    vi.useFakeTimers();
    try {
      for(let i=0;i<8;i++){
        snapshot.notes=[{...snapshot.notes[0],body:'texto '+i,updated:new Date(Date.now()+i).toISOString(),dirty:true}];
        engine.notifyNoteEdit('inbox');
        await vi.advanceTimersByTimeAsync(400);
      }
      expect(fake.notes.get('inbox')?.data.body).toBe('texto 7');
    } finally {engine.stop();vi.useRealTimers();}
  });

  it('settles to synced with pending false after sign-in and migration', async () => {
    const { host } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: true })],
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);
    expect(engine.getState().status).toBe('synced');
    expect(engine.getState().pending).toBe(false);
    expect(engine.getState().message).toBe('Al día');
    expect(formatCloudStatus(engine.getState(), 'sidebar')).toBe('Al día');
    engine.stop();
  });

  it('applies a newer remote edit to the currently open note after the local write flushed', async () => {
    const { host, snapshot } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: false })],
      activeNoteId: 'inbox',
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);

    snapshot.notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\neditado en el escritorio\n',
        updated: '2026-01-02T00:00:00.000Z',
        dirty: true,
      }),
    ];
    const snapshots = vi.spyOn(host, 'getSnapshot');
    engine.notifyNoteEdit('inbox');
    expect(snapshots).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(fake.notes.get('inbox')?.data.body).toContain('escritorio');
    }, { timeout: 2000 });
    await vi.waitFor(() => {
      expect(snapshot.notes[0]?.dirty).toBe(false);
      expect(engine.getState().status).toBe('synced');
      expect(engine.getState().pending).toBe(false);
    });

    const phoneEdit = remoteNote({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\neditado en el teléfono\n',
      updated: '2026-01-03T00:00:00.000Z',
    });
    fake.notes.set('inbox', { id: 'inbox', data: phoneEdit as unknown as DocData });
    fake.emit('users/user-1/notes');

    await vi.waitFor(() => {
      expect(snapshot.notes[0]?.body).toContain('teléfono');
      expect(snapshot.notes[0]?.dirty).toBe(false);
    });
    expect(fake.notes.get('inbox')?.data.body).toContain('teléfono');
    engine.stop();
  });

  it('does not start an infinite write loop when onSnapshot echoes a committed write', async () => {
    const { host, snapshot } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: false })],
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);
    const commitsAfterSignIn = fake.commitCount;

    snapshot.notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nuna sola vez\n',
        updated: '2026-01-02T00:00:00.000Z',
        dirty: true,
      }),
    ];
    engine.notifyLocalChange();
    await vi.waitFor(() => {
      expect(fake.notes.get('inbox')?.data.body).toContain('una sola vez');
    }, { timeout: 2000 });

    fake.emit('users/user-1/notes');
    fake.emit('users/user-1/folders');
    fake.emit('users/user-1/meta/workspace');
    await new Promise((resolve) => setTimeout(resolve, FIRESTORE_WRITE_DEBOUNCE_MS + 250));

    expect(fake.commitCount).toBe(commitsAfterSignIn + 1);
    expect(engine.getState().status).toBe('synced');
    expect(engine.getState().pending).toBe(false);
    engine.stop();
  });

  it('protects active local typing during the debounce window until the write flushes', async () => {
    const { host, snapshot } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: false })],
      activeNoteId: 'inbox',
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);

    snapshot.notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nestoy escribiendo\n',
        updated: '2026-01-04T00:00:00.000Z',
        dirty: true,
      }),
    ];
    const preserve = vi.fn(async (_note: CloudNote) => {});
    host.preserveRemote = preserve;
    engine.notifyNoteEdit('inbox');

    fake.notes.set('inbox', {
      id: 'inbox',
      data: remoteNote({
        id: 'inbox',
        body: '# Inbox\notro dispositivo\n',
        updated: '2026-01-09T00:00:00.000Z',
      }) as unknown as DocData,
    });
    fake.emit('users/user-1/notes');
    await Promise.resolve();
    expect(snapshot.notes[0]?.body).toContain('estoy escribiendo');

    await vi.waitFor(() => {
      expect(fake.notes.get('inbox')?.data.body).toContain('estoy escribiendo');
    }, { timeout: 2000 });
    expect(preserve).toHaveBeenCalledWith(expect.objectContaining({body:expect.stringContaining('otro dispositivo')}));
    engine.stop();
  });

  it('shows a permission error immediately instead of staying on Guardando', async () => {
    const { host, snapshot } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: false })],
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);

    fake.commitImpl = async () => {
      const error = new Error('Missing or insufficient permissions.') as Error & { code: string };
      error.code = 'permission-denied';
      throw error;
    };
    snapshot.notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nno se pudo guardar\n',
        updated: '2026-01-02T00:00:00.000Z',
        dirty: true,
      }),
    ];
    engine.notifyLocalChange();
    await vi.waitFor(() => {
      expect(engine.getState().status).toBe('error');
      expect(engine.getState().pending).toBe(false);
      expect(engine.getState().message).toContain('permiso');
    }, { timeout: 2000 });
    engine.stop();
  });

  it('uploads a local personal dictionary and applies a newer remote dictionary', async () => {
    const { host, snapshot } = createHost({
      notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: false })],
      dictionary: { words: ['ENAP'], updated: '2026-01-02T00:00:00.000Z' },
    });
    const engine = new FirebaseSyncEngine(host);
    await signIn(engine);
    expect(fake.dictionary?.words).toEqual(['ENAP']);

    fake.dictionary = { words: ['ENAP', 'Zettelkasten'], updated: '2026-01-04T00:00:00.000Z' };
    fake.emit('users/user-1/settings/dictionary');
    await vi.waitFor(() => {
      expect(snapshot.dictionary.words).toEqual(['ENAP', 'Zettelkasten']);
    });
    engine.stop();
  });
});
