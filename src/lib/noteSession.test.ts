import { describe, expect, it } from 'vitest';
import { createNote, liveNotes } from './notes';
import { editorMarkdownFromBody } from './editorSync';
import {
  applyEditorBody,
  createBlankDraft,
  emptySession,
  leaveCurrentNote,
  liveNoteCount,
  openExistingNote,
  persistedNotes,
} from './noteSession';
import { isUntouchedBlankDraft, shouldIgnoreDraftEditorUpdate } from './drafts';

describe('untouched new note auto-discard', () => {
  it('discards an untouched empty draft when switching to another note, section, or view', () => {
    const existing = createNote('Guía rápida', [], '# Guía rápida\n\nHola\n');
    const start = emptySession([existing]);
    const before = liveNoteCount(start);
    const drafted = createBlankDraft(start, '');
    expect(liveNoteCount(drafted)).toBe(before + 1);
    expect(persistedNotes(drafted).map((note) => note.id)).toEqual([existing.id]);

    const roundTrip = editorMarkdownFromBody(drafted.notes.find((note) => note.id === drafted.currentId)!.body);
    const draft = drafted.notes.find((note) => note.id === drafted.currentId)!;
    expect(shouldIgnoreDraftEditorUpdate(draft, roundTrip, drafted.drafts)).toBe(true);
    const afterEditor = applyEditorBody(drafted, draft.id, roundTrip);
    expect(afterEditor.drafts.touched).toEqual([]);
    expect(isUntouchedBlankDraft(afterEditor.notes.find((note) => note.id === draft.id)!)).toBe(true);

    const switched = openExistingNote(afterEditor, existing.id);
    expect(liveNoteCount(switched)).toBe(before);
    expect(liveNotes(switched.notes).some((note) => note.title === 'Nueva nota')).toBe(false);
    expect(persistedNotes(switched).map((note) => note.id)).toEqual([existing.id]);

    const draftedAgain = createBlankDraft(switched, 'Estudio');
    const left = leaveCurrentNote(draftedAgain);
    expect(liveNoteCount(left)).toBe(before);
  });

  it('keeps and persists a new note after the user types content', () => {
    const existing = createNote('Guía rápida', [], '# Guía rápida\n');
    const drafted = createBlankDraft(emptySession([existing]), '');
    const draftId = drafted.currentId!;
    const typed = applyEditorBody(drafted, draftId, '# Nueva nota\n\nComprar café\n');
    expect(typed.drafts.touched).toContain(draftId);
    expect(persistedNotes(typed).some((note) => note.id === draftId)).toBe(true);

    const switched = openExistingNote(typed, existing.id);
    expect(liveNotes(switched.notes).some((note) => note.id === draftId)).toBe(true);
    expect(liveNotes(switched.notes).find((note) => note.id === draftId)?.body).toContain('Comprar café');
    expect(liveNoteCount(switched)).toBe(2);
  });

  it('does not delete an existing note that was opened and left without edits', () => {
    const existing = createNote('Mínimos cuadrados', [], '# Mínimos cuadrados\n\nOLS\n', 'Estudio');
    const session = openExistingNote(emptySession([existing]), existing.id);
    const roundTrip = editorMarkdownFromBody(existing.body);
    const viewed = applyEditorBody(session, existing.id, roundTrip);
    const left = leaveCurrentNote(viewed);
    expect(liveNoteCount(left)).toBe(1);
    expect(left.notes[0]?.id).toBe(existing.id);
    expect(left.notes[0]?.deleted).toBe(false);
  });
});
