import { maskMathRegions } from './inlineMath';
import type { Note, TagMatch } from '../types';
import { scanProtectedRegions } from './scan';

export const TAG_RE = /(^|[\s([{"'])#([\p{L}\p{N}_/-]+)/gu;

export function extractTags(text: string): TagMatch[] {
  if(!/#[\p{L}\p{N}_/-]/u.test(text)) return [];
  const mask = scanProtectedRegions(text);
  if(text.includes('$') || text.includes('\\(')) maskMathRegions(text,mask);
  // Wikilink anchors and Markdown links aren't editable tag tokens.
  if(text.includes('[')) {
    for(const m of text.matchAll(/\[\[[^\]\n]*\]\]|\[[^\]\n]*\]\([^\n)]*\)/g)) {
      mask.fill(true,m.index,m.index+m[0].length);
    }
  }
  const tags: TagMatch[] = [];
  const re = new RegExp(TAG_RE.source, 'gu');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const hashIndex = match.index + match[1].length;
    if (mask[hashIndex]) continue;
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
