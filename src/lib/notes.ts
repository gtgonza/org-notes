import type { Note } from '../types';
import { titleFromBody } from './frontmatter';
import { normalizeFolder, notePath } from './paths';
import { uniqueSlug } from './slug';

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeNote(note: Note): Note {
  const folder = normalizeFolder(note.folder);
  return {
    ...note,
    folder,
    lastSyncedPath: note.lastSyncedPath ?? (note.githubSha ? `${note.slug}.md` : null),
  };
}

export function createNote(title: string, existing: Note[], body?: string, folder = ''): Note {
  const dest = normalizeFolder(folder);
  const taken = existing
    .filter((n) => !n.deleted && normalizeFolder(n.folder) === dest)
    .map((n) => n.slug);
  const globalIds = existing.map((n) => n.id);
  const slug = uniqueSlug(title, taken);
  const id = uniqueSlug(slug, globalIds);
  const stamp = nowIso();
  const content = body ?? `# ${title}\n\n`;
  return {
    id,
    slug,
    title: titleFromBody(content, title),
    body: content,
    folder: dest,
    created: stamp,
    updated: stamp,
    deleted: false,
    dirty: true,
    githubSha: null,
    lastSyncedBody: null,
    lastSyncedTitle: null,
    lastSyncedUpdated: null,
    lastSyncedPath: null,
  };
}

export function touchNote(note: Note, patch: Partial<Pick<Note, 'body' | 'title' | 'folder' | 'slug'>>): Note {
  const body = patch.body ?? note.body;
  const title = patch.title ?? titleFromBody(body, note.title);
  return {
    ...note,
    body,
    title,
    folder: patch.folder != null ? normalizeFolder(patch.folder) : normalizeFolder(note.folder),
    slug: patch.slug ?? note.slug,
    updated: nowIso(),
    dirty: true,
    deleted: false,
  };
}

export function liveNotes(notes: Note[]): Note[] {
  return notes.filter((n) => !n.deleted).sort((a, b) => b.updated.localeCompare(a.updated));
}

export function findInbox(notes: Note[]): Note | undefined {
  return liveNotes(notes).find((n) => n.slug === 'inbox' || n.title.toLowerCase() === 'inbox');
}

export function appendInboxEntry(inbox: Note, text: string, stamp = new Date()): Note {
  const when = stamp.toLocaleString('es', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const entry = `- ${when} — ${text.trim()}`;
  let body = inbox.body.replace(/\s*$/, '\n');
  if (/^## Capturas\s*$/m.test(body)) {
    body = `${body.replace(/\s*$/, '\n')}${entry}\n`;
  } else {
    body = `${body}\n## Capturas\n\n${entry}\n`;
  }
  return touchNote(inbox, { body });
}

export function serializeForSync(note: Note): { title: string; body: string; updated: string } {
  return { title: note.title, body: note.body, updated: note.updated };
}

export function currentNotePath(note: Note): string {
  return notePath(note);
}

export function noteChangedSinceSync(note: Note): boolean {
  if (note.lastSyncedBody == null) return note.dirty || !note.githubSha;
  const pathChanged = (note.lastSyncedPath ?? '') !== currentNotePath(note);
  return note.body !== note.lastSyncedBody || note.title !== note.lastSyncedTitle || pathChanged;
}

export function findNoteByRoute(notes: Note[], routeKey: string): Note | undefined {
  const live = notes.filter((n) => !n.deleted);
  return (
    live.find((n) => n.id === routeKey) ||
    live.find((n) => n.slug === routeKey) ||
    live.find((n) => currentNotePath(n) === routeKey || currentNotePath(n) === `${routeKey}.md`)
  );
}
