import type { Note, WikiLink } from '../types';
import { scanProtectedRegions } from './scan';
import { slugify } from './slug';

const WIKILINK_RE = /\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g;

export function extractWikilinks(text: string): WikiLink[] {
  if (!text.includes('[[')) return [];
  const mask = scanProtectedRegions(text);
  const links: WikiLink[] = [];
  const re = new RegExp(WIKILINK_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (mask[match.index]) continue;
    links.push({
      target: match[1].trim(),
      heading: match[2]?.trim() || null,
      alias: match[3]?.trim() || null,
      raw: match[0],
      index: match.index,
    });
  }
  return links;
}

export function resolveNote(
  target: string,
  notes: Pick<Note, 'id' | 'slug' | 'title' | 'deleted'>[],
): Pick<Note, 'id' | 'slug' | 'title' | 'deleted'> | null {
  const live = notes.filter((n) => !n.deleted);
  const needle = target.trim();
  const slug = slugify(needle);
  return (
    live.find((n) => n.title.toLowerCase() === needle.toLowerCase()) ||
    live.find((n) => n.slug === needle || n.slug === slug) ||
    live.find((n) => slugify(n.title) === slug) ||
    null
  );
}

export function wikilinkQueryAt(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const start = before.lastIndexOf('[[');
  if (start === -1) return null;
  const after = before.slice(start + 2);
  if (after.includes(']]') || after.includes('\n')) return null;
  return { start, query: after };
}

export function suggestNotes(
  query: string,
  notes: Array<Pick<Note, 'id' | 'title' | 'slug' | 'deleted'> & { folder?: string }>,
  limit = 8,
): Array<Pick<Note, 'id' | 'title' | 'slug' | 'deleted'> & { folder?: string }> {
  const q = query.trim().toLowerCase();
  return notes
    .filter((n) => !n.deleted)
    .filter((n) => !q || n.title.toLowerCase().includes(q) || n.slug.includes(q))
    .sort((a, b) => a.title.localeCompare(b.title, 'es'))
    .slice(0, limit);
}

export function insertWikilink(text: string, start: number, cursor: number, title: string): { text: string; cursor: number } {
  const after = text.slice(cursor);
  const alreadyClosed = after.startsWith(']]');
  const rest = alreadyClosed ? after.slice(2) : after;
  const next = `${text.slice(0, start)}[[${title}]]${rest}`;
  return { text: next, cursor: start + title.length + 4 };
}
