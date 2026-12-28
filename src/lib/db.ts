import type { AppSettings, Folder, Note } from '../types';
import { clampEditorFontSize, EDITOR_FONT_DEFAULT } from './fontSize';
import { normalizeNote } from './notes';
import { normalizeFolder } from './paths';

const DB_NAME = 'org-notes';
const DB_VERSION = 2;
const NOTES = 'notes';
const META = 'meta';
const FOLDERS = 'folders';

// Share the open connection so pagehide can enqueue a write immediately,
// without waiting for another indexedDB.open event after the page is gone.
let active: IDBDatabase | undefined;
let opening: Promise<IDBDatabase> | undefined;

export function openDb(): Promise<IDBDatabase> {
  if (active) return Promise.resolve(active);
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(NOTES)) db.createObjectStore(NOTES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(FOLDERS)) db.createObjectStore(FOLDERS, { keyPath: 'path' });
    };
    req.onsuccess = () => {
      const db = req.result;
      opening = undefined;
      active = db;
      db.onclose = db.onversionchange = () => {
        if (active === db) active = undefined;
        db.close();
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = undefined;
      reject(req.error);
    };
  });
  return opening;
}

export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject((e.target as IDBRequest).error ?? tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadNotes(): Promise<Note[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES, 'readonly');
    const req = tx.objectStore(NOTES).getAll();
    req.onsuccess = () => resolve(((req.result as Note[]) ?? []).map(normalizeNote));
    req.onerror = () => reject(req.error);
  });
}

export async function deleteNoteRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  tx.objectStore(NOTES).delete(id);
  await txDone(tx);
}

export async function saveNote(note: Note): Promise<void> {
  const db = active ?? await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  const old = tx.objectStore(NOTES).get(note.id);
  old.onsuccess = () => {
    if (old.result && changedContent(old.result,note))
      void keepVersion(old.result,'Edición').catch(reportStorageError);
  };
  tx.objectStore(NOTES).put(normalizeNote(note));
  const done = txDone(tx);
  tx.commit?.();
  await done;
}

export async function saveNotes(notes: Note[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  const store = tx.objectStore(NOTES);
  for (const note of notes) store.put(normalizeNote(note));
  await txDone(tx);
}

export async function replaceAllNotes(notes: Note[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  const store = tx.objectStore(NOTES);
  store.clear();
  for (const note of notes) store.put(normalizeNote(note));
  await txDone(tx);
}

export async function loadFolders(): Promise<Folder[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FOLDERS, 'readonly');
    const req = tx.objectStore(FOLDERS).getAll();
    req.onsuccess = () =>
      resolve(
        ((req.result as Folder[]) ?? []).map((folder) => ({
          ...folder,
          path: normalizeFolder(folder.path),
          githubSha: folder.githubSha ?? null,
        })),
      );
    req.onerror = () => reject(req.error);
  });
}

export async function saveFolder(folder: Folder): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(FOLDERS, 'readwrite');
  tx.objectStore(FOLDERS).put({ ...folder, path: normalizeFolder(folder.path) });
  await txDone(tx);
}

export async function saveFolders(folders: Folder[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(FOLDERS, 'readwrite');
  const store = tx.objectStore(FOLDERS);
  store.clear();
  for (const folder of folders) store.put({ ...folder, path: normalizeFolder(folder.path) });
  await txDone(tx);
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META, 'readonly');
    const req = tx.objectStore(META).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(META, 'readwrite');
  tx.objectStore(META).put(value, key);
  await txDone(tx);
}

const SETTINGS_KEY = 'org-notes-settings';
const WORKSPACE_UPDATED_KEY = 'org-notes-workspace-updated';

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  viewMode: 'preview',
  lastNoteId: null,
  sidebarCollapsed: false,
  collapsedFolders: [],
  selectedFolder: '',
  sectionColors: {},
  pinnedNotes: [],
  pinnedFolders: [],
  pinnedCollapsed: false,
  editorFontSize: EDITOR_FONT_DEFAULT,
};

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      collapsedFolders: Array.isArray(parsed.collapsedFolders) ? parsed.collapsedFolders : [],
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      selectedFolder: typeof parsed.selectedFolder === 'string' ? parsed.selectedFolder : '',
      sectionColors: parsed.sectionColors && typeof parsed.sectionColors === 'object' ? parsed.sectionColors : {},
      pinnedNotes: Array.isArray(parsed.pinnedNotes) ? parsed.pinnedNotes : [],
      pinnedFolders: Array.isArray(parsed.pinnedFolders) ? parsed.pinnedFolders : [],
      pinnedCollapsed: Boolean(parsed.pinnedCollapsed),
      editorFontSize: clampEditorFontSize(parsed.editorFontSize),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadWorkspaceUpdated(): string {
  try {
    return localStorage.getItem(WORKSPACE_UPDATED_KEY) || new Date().toISOString();
  } catch {
    return new Date().toISOString();
  }
}

export function saveWorkspaceUpdated(updated: string): void {
  try {
    localStorage.setItem(WORKSPACE_UPDATED_KEY, updated);
  } catch {
    // Ignore storage failures in private mode.
  }
}

export type Reason = 'Fórmula en conflicto'|'Edición'|'Nube'|'Antes de sincronizar'|'Antes de restaurar'|'Organización';
export interface Revision {
  note: Pick<Note,'id'|'body'|'folder'|'title'|'updated'|'blockIds'|'ink'>;
  reason: Reason;
  time: number;
}

export function reportStorageError(error: unknown) {
  console.error(error);
  window.dispatchEvent(new Event('org-notes-storage-error'));
}

export function changedContent(a: Note,b: Note) {
  return (a.blockIds!==b.blockIds && Boolean(a.ink || b.ink || a.blockIds?.includes(':') || b.blockIds?.includes(':'))) ||
    a.ink !== b.ink || a.body !== b.body || a.folder !== b.folder || a.title !== b.title || a.deleted !== b.deleted;
}

function revisionRange(id: string) {
  return IDBKeyRange.bound(['revision',id],['revision',id,[]]);
}

export async function keepVersion({id,body,folder,title,updated,blockIds,ink}: Revision['note'], reason: Reason) {
  const db = active ?? await openDb();
  const tx = db.transaction(META,'readwrite');
  const store = tx.objectStore(META);
  const keys = store.getAllKeys(revisionRange(id));
  keys.onsuccess = () => {
    const previous = keys.result.at(-1) as [string,string,number,string,string] | undefined;
    const time = Date.now();
    if (previous && reason === 'Edición' && previous[3] === reason && time-previous[2] < 300000) return;
    if (keys.result.some(key => (key as string[])[3] === reason && (key as string[])[4] === updated)) return;
    store.put({note:{id,body,folder,title,updated,blockIds,ink},reason,time},['revision',id,time,reason,updated]);
    for (const key of keys.result.slice(0,Math.max(0,keys.result.length-49))) store.delete(key);
  };
  await txDone(tx);
}

export async function versions(id: string): Promise<Revision[]> {
  const db = await openDb();
  // Wait for the save queued when opening the menu. Its success handler
  // enqueues the revision separately so a quota error cannot abort typing.
  const pending = db.transaction(NOTES);
  pending.objectStore(NOTES).getKey(id);
  await txDone(pending);
  const tx = db.transaction(META);
  const rows = tx.objectStore(META).getAll(revisionRange(id));
  await txDone(tx);
  return rows.result.reverse();
}

export function preserveChanges(before: Note[], after: Note[], reason: Reason) {
  const byId = new Map(before.map(n=>[n.id,n]));
  for (const next of after) {
    const old = byId.get(next.id);
    if (old && changedContent(old,next)) void keepVersion(old,reason).catch(reportStorageError);
  }
}

// Both stores change together or neither does. Refuse to overwrite another
// tab's committed edits while a restore confirmation was open.
export async function commitRecovery(before: Note[], notes: Note[], folders: Folder[], previousFolders: Folder[]) {
  const db = await openDb();
  const tx = db.transaction([NOTES,FOLDERS],'readwrite');
  const stored = tx.objectStore(NOTES);
  const dirs = tx.objectStore(FOLDERS);
  const read = stored.getAll();
  const paths = dirs.getAll();
  let stale = false;
  paths.onsuccess = () => {
    const expected = new Map(before.map(n=>[n.id,n]));
    const expectedFolders = new Map(previousFolders.map(f=>[f.path,f]));
    if (read.result.length !== expected.size || paths.result.length !== expectedFolders.size ||
        read.result.some(n => !expected.has(n.id) || changedContent(expected.get(n.id)!,n)) ||
        paths.result.some(f => expectedFolders.get(f.path)?.deleted !== f.deleted)) {
      stale = true;
      tx.abort();
      return;
    }
    for (const n of notes) if (n !== expected.get(n.id)) stored.put(n);
    for (const f of folders) if (f !== expectedFolders.get(f.path)) dirs.put(f);
  };
  try { await txDone(tx); } catch (error) {
    if (stale) throw new Error('La biblioteca cambió. Recarga y revisa los datos antes de restaurar.');
    throw error;
  }
}
