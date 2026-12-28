import type { Note } from '../types';
import { titleFromBody } from './frontmatter';

export const DRAFT_TITLE = 'Nueva nota';
export const DRAFTS_KEY = 'org-notes-drafts';

export interface DraftState {
  ids: string[];
  touched: string[];
}

export function blankDraftBody(title = DRAFT_TITLE): string {
  return `# ${title}\n\n`;
}

export function isUntouchedBlankDraft(note: Pick<Note, 'title' | 'body' | 'ink'>, createdTitle = DRAFT_TITLE): boolean {
  const title = note.title.trim();
  const untitled = !title || title === createdTitle || title === 'Sin título';
  const compact = note.body.replace(/\s+/g, ' ').trim();
  const emptyBody = !compact || compact === createdTitle || compact === `# ${createdTitle}`;
  return !note.ink && untitled && emptyBody;
}

export function emptyDraftState(): DraftState {
  return { ids: [], touched: [] };
}

export function loadDraftState(): DraftState {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return emptyDraftState();
    const parsed = JSON.parse(raw) as Partial<DraftState>;
    return {
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((id) => typeof id === 'string') : [],
      touched: Array.isArray(parsed.touched) ? parsed.touched.filter((id) => typeof id === 'string') : [],
    };
  } catch {
    return emptyDraftState();
  }
}

export function saveDraftState(state: DraftState): void {
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(state));
}

export function registerDraft(state: DraftState, id: string): DraftState {
  if (state.ids.includes(id)) return state;
  return { ids: [...state.ids, id], touched: state.touched.filter((item) => item !== id) };
}

export function markDraftTouched(state: DraftState, id: string): DraftState {
  if (!state.ids.includes(id) || state.touched.includes(id)) return state;
  return { ...state, touched: [...state.touched, id] };
}

export function forgetDraft(state: DraftState, id: string): DraftState {
  return {
    ids: state.ids.filter((item) => item !== id),
    touched: state.touched.filter((item) => item !== id),
  };
}

export function shouldDiscardDraft(note: Note, state: DraftState): boolean {
  if (note.deleted) return false;
  if (!state.ids.includes(note.id)) return false;
  if (state.touched.includes(note.id)) return false;
  return isUntouchedBlankDraft(note);
}

/** Blank “Nueva nota” leftovers from the previous persist-on-create bug. */
export function isGhostBlankDraft(note: Note): boolean {
  if (note.deleted || !isUntouchedBlankDraft(note)) return false;
  if (note.title.trim() && note.title.trim() !== DRAFT_TITLE) return false;
  return note.id === 'nueva-nota' || note.id.startsWith('nueva-nota-') || note.slug === 'nueva-nota' || note.slug.startsWith('nueva-nota-');
}

export function isEphemeralDraft(note: Note, state: DraftState): boolean {
  return shouldDiscardDraft(note, state);
}

export function untouchedDraftIds(notes: Note[], state: DraftState): string[] {
  return notes.filter((note) => shouldDiscardDraft(note, state)).map((note) => note.id);
}

export function draftsToDiscard(notes: Note[], state: DraftState, keepId?: string | null): Note[] {
  return notes.filter((note) => note.id !== keepId && shouldDiscardDraft(note, state));
}

export function discardDraftNotes(notes: Note[], discarded: Note[]): Note[] {
  const ids = new Set(discarded.map((note) => note.id));
  return notes.flatMap((note) => {
    if (!ids.has(note.id)) return [note];
    if (note.githubSha || note.lastSyncedUpdated) {
      return [{ ...note, deleted: true, dirty: true, updated: new Date().toISOString() }];
    }
    return [];
  });
}

export function notesToPersist(notes: Note[], state: DraftState): Note[] {
  return notes.filter((note) => !shouldDiscardDraft(note, state));
}

export function editorBodyIsBlankDraft(body: string, createdTitle = DRAFT_TITLE): boolean {
  return isUntouchedBlankDraft({ title: titleFromBody(body, ''), body }, createdTitle);
}

/** Editor round-trips such as `# Nueva nota\\n\\n` → `# Nueva nota\\n` are not user edits. */
export function shouldIgnoreDraftEditorUpdate(note: Note, nextBody: string, state: DraftState): boolean {
  if (!state.ids.includes(note.id) || state.touched.includes(note.id)) return false;
  return isUntouchedBlankDraft(note) && editorBodyIsBlankDraft(nextBody);
}

export function shouldMarkDraftTouched(note: Note, nextBody: string, state: DraftState): boolean {
  if (!state.ids.includes(note.id) || state.touched.includes(note.id)) return false;
  if (shouldIgnoreDraftEditorUpdate(note, nextBody, state)) return false;
  return nextBody !== note.body || !editorBodyIsBlankDraft(nextBody);
}
