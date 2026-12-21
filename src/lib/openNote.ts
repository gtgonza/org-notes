import type { Note } from '../types';
import { currentNotePath, findNoteByRoute } from './notes';

/**
 * Remembers which note is open and every route key (slug / id) it has been
 * addressed by while it stayed open. The slug follows the title on every
 * keystroke, so the URL can briefly hold a slug that the note no longer has;
 * this lets the app keep the same note open instead of losing it.
 */
export interface OpenNoteMemory {
  id: string;
  keys: string[];
}

function routeKeysFor(note: Note): string[] {
  const keys = [note.slug, note.id, currentNotePath(note), `${currentNotePath(note)}.md`];
  return keys.filter((key): key is string => Boolean(key));
}

/** Records that `note` is open, keeping the keys it used earlier while open. */
export function rememberOpenNote(previous: OpenNoteMemory | null, note: Note): OpenNoteMemory {
  const keys = new Set(previous && previous.id === note.id ? previous.keys : []);
  for (const key of routeKeysFor(note)) keys.add(key);
  return { id: note.id, keys: [...keys] };
}

function liveNoteById(notes: Note[], id: string | null | undefined): Note | undefined {
  if (!id) return undefined;
  return notes.find((note) => note.id === id && !note.deleted);
}

/**
 * Resolves the note shown for a `#/n/<slug>` route.
 *
 * - If the route key is one the open note has used (its current slug/id or an
 *   earlier slug it had while open), the open note wins, even if another note
 *   has since taken that old slug.
 * - Otherwise the route key is looked up normally (slug, legacy id, path).
 * - If nothing matches but the remembered note is still alive, it stays open:
 *   the URL is stale because the title changed while typing.
 */
export function resolveOpenNote(notes: Note[], routeSlug: string, memory: OpenNoteMemory | null): Note | undefined {
  const remembered = liveNoteById(notes, memory?.id);
  if (remembered && memory && (memory.keys.includes(routeSlug) || routeKeysFor(remembered).includes(routeSlug))) {
    return remembered;
  }
  const byRoute = findNoteByRoute(notes, routeSlug);
  if (byRoute) return byRoute;
  return remembered;
}

/**
 * Called when the hash changes because of real navigation (link, back/forward,
 * opening another note). The navigated route becomes authoritative.
 */
export function memoryAfterNavigation(notes: Note[], routeSlug: string | null): OpenNoteMemory | null {
  if (routeSlug == null) return null;
  const found = findNoteByRoute(notes, routeSlug);
  return found ? rememberOpenNote(null, found) : null;
}
