import { getMeta, setMeta } from './db';

type Folds = Record<string,number[]>;
const key='org-notes:pending-folds:v1';

// Note edits and fold metadata use separate IndexedDB transactions. A reload
// can interrupt either one. Stage only fold changes, never ordinary typing.
export async function saveFolds(folds:Folds) {
  const raw=JSON.stringify(folds);
  try { sessionStorage.setItem(key,raw); } catch { /* IndexedDB still works. */ }
  await setMeta('folds',folds);
  try {
    if(sessionStorage.getItem(key)===raw) sessionStorage.removeItem(key);
  } catch { /* Replaying the same fold state is harmless. */ }
}

export async function loadFolds():Promise<Folds> {
  let pending:Folds|undefined;
  try {
    const raw=sessionStorage.getItem(key);
    if(raw) {
      const value=JSON.parse(raw);
      if(value && typeof value==='object' && !Array.isArray(value) &&
        Object.values(value).every(lines=>Array.isArray(lines) && lines.every(Number.isSafeInteger)))
        pending=value;
    }
  } catch { /* Fall back to the last committed state. */ }
  if(!pending) return await getMeta<Folds>('folds') ?? {};
  await saveFolds(pending);
  return pending;
}
