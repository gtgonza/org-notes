import type { Note, TagMatch } from '../types';
import { scanProtectedRegions } from './scan';

const TAG_RE = /(^|[\s([{"'])#([\p{L}\p{N}_/-]+)/gu;

export function extractTags(text: string): TagMatch[] {
  const mask = scanProtectedRegions(text);
  const tags: TagMatch[] = [];
  const re = new RegExp(TAG_RE.source, 'gu');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const hashIndex = match.index + match[1].length;
    if (mask[hashIndex]) continue;
    const lineStart = text.lastIndexOf('\n', hashIndex - 1) + 1;
    const linePrefix = text.slice(lineStart, hashIndex);
    if (/^#{1,6}\s*$/.test(linePrefix) || /^#{1,6}$/.test(text.slice(lineStart, hashIndex + 1))) continue;
    if (/^#{1,6}\s/.test(text.slice(lineStart))) {
      // heading line: ignore the heading marker hashes, but allow tags later in the heading
      if (hashIndex === lineStart) continue;
    }
    tags.push({ tag: match[2], index: hashIndex });
  }
  return tags;
}

export function uniqueTags(text: string): string[] {
  return [...new Set(extractTags(text).map((t) => t.tag.toLowerCase()))];
}

export function collectAllTags(notes: Note[]): string[] {
  const set = new Set<string>();
  for (const note of notes) {
    if (note.deleted) continue;
    for (const tag of uniqueTags(`${note.title}\n${note.body}`)) set.add(tag);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

export function noteHasTag(note: Note, tag: string): boolean {
  const needle = tag.replace(/^#/, '').toLowerCase();
  return uniqueTags(`${note.title}\n${note.body}`).includes(needle);
}
