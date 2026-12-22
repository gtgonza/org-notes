import type { Note, SearchHit } from '../types';
import { parseHeadings } from './markdown';
import { normalizeFolder, notePath } from './paths';
import { uniqueTags } from './tags';

export function foldSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Notes are replaced, never mutated, on edit/move. Only index unchanged
// versions once, and release their search data as soon as they are discarded.
function indexNote(note: Note) {
  return {
    title: foldSearch(note.title),
    body: foldSearch(note.body),
    folder: foldSearch(normalizeFolder(note.folder)),
    path: foldSearch(notePath(note)),
    tags: undefined as string[] | undefined,
    headings: undefined as string[] | undefined,
  };
}
const searchIndex = new WeakMap<Note, ReturnType<typeof indexNote>>();

export function searchNotes(notes: Note[], query: string): SearchHit[] {
  const live = notes.filter((n) => !n.deleted);
  const q = foldSearch(query.trim().replace(/^#/, ''));
  if (!q) {
    return live
      .slice()
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .map((note) => ({ note, score: 0, reason: '' }));
  }

  const hits: SearchHit[] = [];
  for (const note of live) {
    let entry = searchIndex.get(note);
    if (!entry) {
      entry = indexNote(note);
      searchIndex.set(note, entry);
    }
    const { title, body, folder, path } = entry;
    // Every heading and tag is a substring of the title or body.
    const inText = title.includes(q) || body.includes(q);
    if (!inText && !path.includes(q) && !folder.includes(q)) continue;
    const tags = inText ? entry.tags ??= uniqueTags(note.title + '\n' + note.body).map(foldSearch) : [];
    const headings = inText ? entry.headings ??= parseHeadings(note.body).map(h => foldSearch(h.text)) : [];
    let score = 0;
    let reason = '';

    if (title === q) {
      score += 100;
      reason = 'Título';
    } else if (title.startsWith(q)) {
      score += 80;
      reason = 'Título';
    } else if (title.includes(q)) {
      score += 60;
      reason = 'Título';
    }

    if (tags.some((t) => t === q || t.includes(q) || `#${t}` === q)) {
      score += 40;
      reason = reason || 'Etiqueta';
    }
    if (headings.some((h) => h.includes(q))) {
      score += 30;
      reason = reason || 'Encabezado';
    }
    if (folder && (folder === q || folder.includes(q) || folder.split('/').some((part) => part.includes(q)))) {
      score += 25;
      reason = reason || 'Carpeta';
    } else if (path.includes(q)) {
      score += 20;
      reason = reason || 'Carpeta';
    }
    if (body.includes(q)) {
      score += 10;
      reason = reason || 'Texto';
    }

    if (score > 0) hits.push({ note, score, reason });
  }

  return hits.sort((a, b) => b.score - a.score || b.note.updated.localeCompare(a.note.updated));
}
