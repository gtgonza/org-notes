import { getMeta, openDb, txDone } from './db';
import type { Library, Policy, Workspace } from './recovery';

export type BackupKey = [string,number,string,number];
export type Job = {kind:'Automático'|'Manual'|'Antes de restaurar'; workspace: Workspace; policy: Policy};
export const directoryKey = 'backup-directory';
export const backupRange = () => IDBKeyRange.bound(['backup'],['backup',[]]);

export async function listBackups() {
  const tx = (await openDb()).transaction('meta');
  const keys = tx.objectStore('meta').getAllKeys(backupRange());
  await txDone(tx);
  return (keys.result as BackupKey[]).reverse();
}

export async function readBackup(key: BackupKey): Promise<Blob> {
  const tx = (await openDb()).transaction('meta');
  const read = tx.objectStore('meta').get(key);
  await txDone(tx);
  if (typeof read.result === 'string') return new Blob([read.result],{type:'application/json'});
  if (!(read.result instanceof Blob)) throw new Error('Respaldo no disponible. Actualiza la lista.');
  return read.result;
}

export function ws({words,sectionColors,pinnedFolders,pinnedNotes}: Workspace): Workspace {
  return {words,sectionColors,pinnedFolders,pinnedNotes};
}

export async function snapshot(workspace: Workspace): Promise<Library> {
  const tx = (await openDb()).transaction(['notes','folders']);
  const notes = tx.objectStore('notes').getAll();
  const folders = tx.objectStore('folders').getAll();
  await txDone(tx);
  return {...workspace,notes:notes.result,folders:folders.result};
}

export async function directory() {
  return getMeta<FileSystemDirectoryHandle | null>(directoryKey);
}
