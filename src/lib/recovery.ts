import type { AppSettings, Folder, Note } from '../types';
import { normalizeFolder } from './paths';
import { assignNoteSlugs } from './notes';

export type Workspace = Pick<AppSettings,'sectionColors'|'pinnedFolders'|'pinnedNotes'> & { words: string[] };
export interface Library extends Workspace { notes: Note[]; folders: Folder[] }
export interface Policy { days: number; copies: number; hours: number }
export const defaults: Policy = {days:30,copies:7,hours:24};
export const policyKey = 'org-notes.recovery.v1';
export function policy(): Policy {
  try {
    const v = JSON.parse(localStorage.getItem(policyKey) || '{}');
    return {
      days:[7,30,90,365,0].includes(v.days) ? v.days : defaults.days,
      copies:[3,7,14,30].includes(v.copies) ? v.copies : defaults.copies,
      hours:[1,6,24].includes(v.hours) ? v.hours : defaults.hours,
    };
  } catch { return defaults; }
}

export function inTrash(note: Note, days: number, now = Date.now()) {
  return note.deleted && (!days || !(Date.parse(note.updated) < now - days * 86400000));
}

// Highlight line changes with bounded memory even on very large notes.
export function compareLines(previous: string, current: string) {
  const a = previous.split('\n'), b = current.split('\n');
  const result: {kind:'same'|'added'|'removed'; text:string}[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { result.push({kind:'same', text:a[i++]}); j++; continue; }
    let del = Number(i < a.length), add = Number(j < b.length);
    for (let k = 1; k <= 32; k++) {
      if (i+k < a.length && a[i+k] === b[j]) { del = k; add = 0; break; }
      if (j+k < b.length && b[j+k] === a[i]) { add = k; del = 0; break; }
      if (i+k < a.length && a[i+k] === b[j+k]) { del = add = k; break; }
    }
    while (del--) result.push({kind:'removed', text:a[i++]});
    while (add--) result.push({kind:'added', text:b[j++]});
  }
  return result;
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x=>typeof x === 'string');
function validLibrary(v: Library) {
  if (!v || !Array.isArray(v.notes) || !Array.isArray(v.folders) || !strings(v.words) ||
      !strings(v.pinnedFolders) || !strings(v.pinnedNotes) || !v.sectionColors ||
      typeof v.sectionColors !== 'object' || Array.isArray(v.sectionColors) ||
      !strings(Object.values(v.sectionColors))) return false;
  const base = (n: Note|Folder) => n && typeof n.deleted === 'boolean' &&
    strings([n.created,n.updated]) && Number.isFinite(Date.parse(n.updated));
  return v.notes.every(n => base(n) && strings([n.body,n.title,n.slug,n.id,n.folder]) && n.id.trim() &&
    !/[\/\\\u0000-\u001f]/.test(n.id) && normalizeFolder(n.folder) === n.folder) &&
    v.folders.every(f => base(f) && typeof f.path === 'string' && f.path && normalizeFolder(f.path) === f.path) &&
    new Set(v.notes.map(n=>n.id)).size === v.notes.length &&
    new Set(v.folders.map(f=>f.path)).size === v.folders.length;
}

async function digest(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function encodeBackup(library: Library, time = Date.now()) {
  if (!validLibrary(library)) throw new Error('Hay datos incompatibles en la biblioteca.');
  const data = {format:'org-notes/1',time,library};
  return JSON.stringify({data,sha256:await digest(JSON.stringify(data))});
}

export async function decodeBackup(raw: string): Promise<Library> {
  let file;
  try { file = JSON.parse(raw); } catch { throw new Error('El archivo no es un respaldo JSON válido.'); }
  if (file?.data?.format !== 'org-notes/1' || !validLibrary(file.data.library))
    throw new Error('Formato incompatible o biblioteca incompleta.');
  if (await digest(JSON.stringify(file.data)) !== file.sha256)
    throw new Error('El respaldo está dañado o fue modificado.');
  return file.data.library;
}

// Keep deletion markers for sync, including records created after the backup.
export function restoreLibrary(current: Library, saved: Library, stamp = new Date().toISOString()): Library {
  const ids = new Set(saved.notes.map(n=>n.id));
  const paths = new Set(saved.folders.map(f=>f.path));
  const notes = saved.notes.map(({id,title,body,folder,slug,created,deleted,blockIds,ink}):Note=>({
    ...(typeof ink==="string" ? {ink} : {}),
    ...(typeof blockIds==="string" ? {blockIds} : {}),
    id,title,body,folder,slug,created,deleted,updated:stamp,dirty:true,githubSha:null,
    lastSyncedBody:null,lastSyncedTitle:null,lastSyncedUpdated:null,lastSyncedPath:null,
  }));
  for (const n of current.notes) if (!ids.has(n.id)) notes.push(n.deleted ? n : {...n,deleted:true,dirty:true,updated:stamp});
  const folders = saved.folders.map(({path,created,deleted}):Folder=>({
    path,created,deleted,updated:stamp,dirty:true,githubSha:null,
  }));
  for (const f of current.folders) if (!paths.has(f.path)) folders.push(f.deleted ? f : {...f,deleted:true,dirty:true,updated:stamp});
  return {...saved,notes:assignNoteSlugs(notes),folders};
}
