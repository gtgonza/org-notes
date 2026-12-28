import type { Note } from '../types';

// IndexedDB may abort a transaction as the page exits. Keep a tab-local copy
// only across navigation, never on the keystroke path.
const key = 'org-notes:pending-edits:v1';

export function checkpointEdits(edits: Note[]) {
  if (!edits.length) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(edits));
  } catch {
    // Restricted storage or quota exhaustion must not block the IDB flush.
  }
}

export function recoverEdits(stored: Note[], edits: Note[], touchedDrafts: string[]): Note[] {
  const result = stored.slice();
  for (const edit of edits) {
    if (!edit?.dirty || edit.deleted || typeof edit.id !== 'string' || typeof edit.body !== 'string' ||
        typeof edit.title !== 'string' || typeof edit.updated !== 'string') continue;
    const index = result.findIndex(n => n.id === edit.id);
    if (index < 0) {
      if (touchedDrafts.includes(edit.id)) result.push(edit);
      continue;
    }
    const current = result[index];
    if (current.deleted || edit.created !== current.created || current.updated >= edit.updated) continue;
    result[index] = { ...current, ink:edit.ink, body: edit.body, blockIds:edit.blockIds, title: edit.title, updated: edit.updated, dirty: true };
  }
  return result;
}

export async function restoreCheckpoint(stored: Note[], touched: string[], save: (notes: Note[]) => Promise<void>) {
  let raw: string | null;
  let edits: Note[];
  try {
    raw = sessionStorage.getItem(key);
    if (!raw) return stored;
    edits = JSON.parse(raw);
    if (!Array.isArray(edits)) return stored;
  } catch {
    return stored;
  }
  const next = recoverEdits(stored, edits, touched);
  const changed = next.filter((note, index) => note !== stored[index]);
  if (changed.length) await save(changed);
  try {
    if (sessionStorage.getItem(key) === raw) sessionStorage.removeItem(key);
  } catch {
    // Replaying a committed version is idempotent.
  }
  return next;
}
