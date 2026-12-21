import type { AppSettings, GithubSettings, Note } from '../types';

const DB_NAME = 'org-notes';
const DB_VERSION = 1;
const NOTES = 'notes';
const META = 'meta';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(NOTES)) db.createObjectStore(NOTES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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
    req.onsuccess = () => resolve((req.result as Note[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveNote(note: Note): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  tx.objectStore(NOTES).put(note);
  await txDone(tx);
}

export async function saveNotes(notes: Note[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  const store = tx.objectStore(NOTES);
  for (const note of notes) store.put(note);
  await txDone(tx);
}

export async function replaceAllNotes(notes: Note[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(NOTES, 'readwrite');
  const store = tx.objectStore(NOTES);
  store.clear();
  for (const note of notes) store.put(note);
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
const GITHUB_KEY = 'org-notes-github';

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { theme: 'light', viewMode: 'preview', lastNoteId: null };
    return { theme: 'light', viewMode: 'preview', lastNoteId: null, ...JSON.parse(raw) };
  } catch {
    return { theme: 'light', viewMode: 'preview', lastNoteId: null };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadGithubSettings(): GithubSettings {
  try {
    const raw = localStorage.getItem(GITHUB_KEY);
    if (!raw) return { repo: '', branch: 'main', token: '' };
    const parsed = JSON.parse(raw) as GithubSettings;
    return { repo: parsed.repo ?? '', branch: parsed.branch || 'main', token: parsed.token ?? '' };
  } catch {
    return { repo: '', branch: 'main', token: '' };
  }
}

export function saveGithubSettings(settings: GithubSettings): void {
  localStorage.setItem(GITHUB_KEY, JSON.stringify(settings));
}
