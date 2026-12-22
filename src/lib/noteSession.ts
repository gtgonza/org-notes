import type { Note } from '../types';
import { createCapturedNote } from './capture';
import {
  discardDraftNotes,
  draftsToDiscard,
  emptyDraftState,
  forgetDraft,
  markDraftTouched,
  notesToPersist,
  registerDraft,
  shouldIgnoreDraftEditorUpdate,
  shouldMarkDraftTouched,
  type DraftState,
} from './drafts';
import { titleFromBody } from './frontmatter';
import { assignNoteSlugs, createNote, liveNotes, touchNote } from './notes';

export interface NoteSession {
  notes: Note[];
  drafts: DraftState;
  currentId: string | null;
}

export function emptySession(notes: Note[] = []): NoteSession {
  return { notes, drafts: emptyDraftState(), currentId: notes.find((note) => !note.deleted)?.id ?? null };
}

export function liveNoteCount(session: NoteSession): number {
  return liveNotes(session.notes).length;
}

export function persistedNotes(session: NoteSession): Note[] {
  return notesToPersist(session.notes, session.drafts);
}

function discardLeavingDrafts(session: NoteSession, keepId?: string | null): NoteSession {
  const discarded = draftsToDiscard(session.notes, session.drafts, keepId);
  if (!discarded.length) return { ...session, currentId: keepId === undefined ? session.currentId : keepId };
  let drafts = session.drafts;
  for (const note of discarded) drafts = forgetDraft(drafts, note.id);
  const notes = discardDraftNotes(session.notes, discarded);
  const currentId = keepId === undefined ? session.currentId : keepId;
  const stillOpen = currentId && notes.some((note) => note.id === currentId && !note.deleted);
  return {
    notes,
    drafts,
    currentId: stillOpen ? currentId : keepId ?? null,
  };
}

export function createBlankDraft(session: NoteSession, folder = ''): NoteSession {
  const cleaned = discardLeavingDrafts(session, null);
  const created = createNote('Nueva nota', cleaned.notes, undefined, folder);
  return {
    notes: assignNoteSlugs([...cleaned.notes, created]),
    drafts: registerDraft(cleaned.drafts, created.id),
    currentId: created.id,
  };
}

export function applyEditorBody(session: NoteSession, id: string, body: string): NoteSession {
  const note = session.notes.find((item) => item.id === id);
  if (!note) return session;
  if (shouldIgnoreDraftEditorUpdate(note, body, session.drafts)) return session;
  const touched = touchNote(note, { body, title: titleFromBody(body, '') });
  const drafts = shouldMarkDraftTouched(note, body, session.drafts)
    ? markDraftTouched(session.drafts, id)
    : session.drafts;
  return {
    ...session,
    drafts,
    notes: assignNoteSlugs(session.notes.map((item) => (item.id === id ? touched : item))),
  };
}

export function openExistingNote(session: NoteSession, id: string): NoteSession {
  return discardLeavingDrafts({ ...session, currentId: id }, id);
}

export function leaveCurrentNote(session: NoteSession): NoteSession {
  return discardLeavingDrafts(session, null);
}

export function saveQuickCapture(session: NoteSession, text: string): NoteSession {
  const created = createCapturedNote(text, session.notes);
  if (!created) return session;
  return {
    ...session,
    notes: assignNoteSlugs([...session.notes, created]),
  };
}

export function cancelQuickCapture(session: NoteSession): NoteSession {
  return session;
}
