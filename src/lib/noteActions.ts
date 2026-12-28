import type { Note } from '../types';
import { createNote } from './notes';

export function duplicateNote(note: Note, notes: Note[]): Note {
  const title = `${note.title} (copia)`;
  const body = /^#\s+/m.test(note.body)
    ? note.body.replace(/^#\s+(?:(?:TODO|DONE)\s+)?(.+)$/m, `# ${title}`)
    : `# ${title}\n\n${note.body}`.replace(/\n*$/, '\n');
  const created = createNote(title, notes, body, note.folder);
  return { ...created, ink:note.ink, blockIds:note.blockIds, title, body };
}

export function softDeleteNote(note: Note, stamp = new Date().toISOString()): Note {
  return { ...note, deleted: true, dirty: true, updated: stamp };
}
