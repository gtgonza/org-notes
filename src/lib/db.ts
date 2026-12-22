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

function openDb(): Promise<IDBDatabase> {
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

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
