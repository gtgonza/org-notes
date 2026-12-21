import type { Backlink, Note } from '../types';
import { extractPlainText } from './markdown';
import { extractWikilinks, resolveNote } from './wikilinks';

export function snippetAround(body: string, index: number): string {
  const lineStart = body.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const nextBreak = body.indexOf('\n', index);
  const lineEnd = nextBreak === -1 ? body.length : nextBreak;
  const snippet = body
    .slice(lineStart, lineEnd)
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias || target)
    .replace(/^#{1,6}\s+(?:(?:TODO|DONE)\s+)?/, '')
    .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return snippet || extractPlainText(body.slice(Math.max(0, index - 48), index + 48));
}

export function computeBacklinks(notes: Note[]): Map<string, Backlink[]> {
  const live = notes.filter((n) => !n.deleted);
  const map = new Map<string, Backlink[]>();
  for (const note of live) map.set(note.id, []);

  for (const source of live) {
    const links = extractWikilinks(source.body);
    const seen = new Set<string>();
    for (const link of links) {
      const target = resolveNote(link.target, live);
      if (!target || target.id === source.id) continue;
      const key = `${source.id}->${target.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const list = map.get(target.id) ?? [];
      list.push({
        fromId: source.id,
        fromTitle: source.title,
        snippet: snippetAround(source.body, link.index),
      });
      map.set(target.id, list);
    }
  }

  for (const [id, list] of map) {
    list.sort((a, b) => a.fromTitle.localeCompare(b.fromTitle, 'es'));
    map.set(id, list);
  }
  return map;
}
