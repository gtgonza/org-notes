import type { Note } from '../types';
import { titleFromBody } from './frontmatter';
import { normalizeFolder, notePath } from './paths';
import { titleSlug, uniqueSlug } from './slug';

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
  const takenSlugs = existing.filter((n) => !n.deleted).map((n) => n.slug);
  const globalIds = existing.map((n) => n.id);
  const stamp = nowIso();
  const content = body ?? `# ${title}\n\n`;
  const resolvedTitle = titleFromBody(content, title);
  const id = uniqueSlug(titleSlug(resolvedTitle, 'nota'), globalIds);
  const slug = uniqueSlug(titleSlug(resolvedTitle, id), takenSlugs);
  return {
    id,
    slug,
    title: resolvedTitle,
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

export function assignNoteSlugs(notes: Note[]): Note[] {
  const live = notes
    .filter((note) => !note.deleted)
    .slice()
    .sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  const taken = new Set<string>();
  const slugById = new Map<string, string>();
  for (const note of live) {
    const base = titleSlug(note.title, note.id);
    let slug = base;
    let index = 2;
    while (taken.has(slug)) {
      slug = `${base}-${index}`;
      index += 1;
    }
    taken.add(slug);
    slugById.set(note.id, slug);
  }
  return notes.map((note) => {
    const slug = slugById.get(note.id);
    if (!slug || slug === note.slug) return note;
    return { ...note, slug, dirty: true, updated: nowIso() };
  });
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

export function currentNotePath(note: Note): string {
  return notePath(note);
}

export function findNoteByRoute(notes: Note[], routeKey: string): Note | undefined {
  const live = notes.filter((n) => !n.deleted);
  return (
    live.find((n) => n.slug === routeKey) ||
    live.find((n) => n.id === routeKey) ||
    live.find((n) => currentNotePath(n) === routeKey || currentNotePath(n) === `${routeKey}.md`)
  );
}
