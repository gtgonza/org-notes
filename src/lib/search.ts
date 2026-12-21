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
    const title = foldSearch(note.title);
    const tags = uniqueTags(`${note.title}\n${note.body}`).map(foldSearch);
    const headings = parseHeadings(note.body).map((h) => foldSearch(h.text));
    const body = foldSearch(note.body);
    const folder = foldSearch(normalizeFolder(note.folder));
    const path = foldSearch(notePath(note));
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
