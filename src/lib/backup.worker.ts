import { openDb, txDone } from './db';
import { backupRange, directory, snapshot, type Job, type BackupKey } from './backups';
import { encodeBackup, decodeBackup } from './recovery';

async function save({kind,workspace,policy}: Job) {
  const library = await snapshot(workspace);
  const time = Date.now();
  const raw = await encodeBackup(library,time);
  await decodeBackup(raw);
  const blob = new Blob([raw],{type:'application/json'});
  const db = await openDb();
  const tx = db.transaction('meta','readwrite');
  const store = tx.objectStore('meta');
  const keys = store.getAllKeys(backupRange());
  let written = false;
  keys.onsuccess = () => {
    const copies = (keys.result as BackupKey[]).filter(k=>k[2]===kind).reverse();
    if (kind === 'Automático' && copies.length && time-copies[0][1] < policy.hours*3600000) return;
    store.put(raw,['backup',time,kind,library.notes.filter(n=>!n.deleted).length]);
    for (const key of copies.slice(policy.copies-1)) store.delete(key);
    written = true;
  };
  await txDone(tx);
  if (!written || kind !== 'Automático') return;
  const folder = await directory();
  if (!folder) return;
  try {
    const file = await folder.getFileHandle('org-notes-'+time+'.json',{create:true});
    const stream = await file.createWritable();
    await stream.write(blob);
    await stream.close();
    await decodeBackup(await (await file.getFile()).text());
  } catch {
    throw new Error('Copia local guardada. Vuelve a autorizar la carpeta de exportación.');
  }
}

self.onmessage = (event: MessageEvent<Job>) => {
  save(event.data).then(()=>self.postMessage({ok:true})).catch(error=>self.postMessage({error:String(error)}));
};
