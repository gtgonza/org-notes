import type { Note } from '../types';
import { titleFromBody } from './frontmatter';
import { uniqueSlug } from './slug';

export function nowIso(): string {
  return new Date().toISOString();
}

export function createNote(title: string, existing: Note[], body?: string): Note {
  const taken = existing.filter((n) => !n.deleted).map((n) => n.slug);
  const slug = uniqueSlug(title, taken);
  const stamp = nowIso();
  const content = body ?? `# ${title}\n\n`;
  return {
    id: slug,
    slug,
    title: titleFromBody(content, title),
    body: content,
    created: stamp,
    updated: stamp,
    deleted: false,
    dirty: true,
    githubSha: null,
    lastSyncedBody: null,
    lastSyncedTitle: null,
    lastSyncedUpdated: null,
  };
}

export function touchNote(note: Note, patch: Partial<Pick<Note, 'body' | 'title'>>): Note {
  const body = patch.body ?? note.body;
  const title = patch.title ?? titleFromBody(body, note.title);
  return {
    ...note,
    body,
    title,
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

export function noteChangedSinceSync(note: Note): boolean {
  if (note.lastSyncedBody == null) return note.dirty || !note.githubSha;
  return note.body !== note.lastSyncedBody || note.title !== note.lastSyncedTitle;
}
