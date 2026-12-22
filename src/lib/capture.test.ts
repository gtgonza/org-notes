import { describe, expect, it } from 'vitest';
import { captureBodyFromText, captureTitleFromText, createCapturedNote, isBlankCapture } from './capture';
import { createNote, liveNotes } from './notes';
import { isLegacyInboxHash } from './routes';
import { starterNotes } from './starter';
import { switcherItems } from './switcher';
import * as notesApi from './notes';
import {
  cancelQuickCapture,
  emptySession,
  liveNoteCount,
  saveQuickCapture,
} from './noteSession';

describe('captura rápida', () => {
  it('derives a title from the first non-empty line and saves in Sin sección', () => {
    const existing = [createNote('Otra', [], '# Otra\n', 'Estudio')];
    const captured = createCapturedNote('Comprar leche\ny pan', existing);
    expect(captured).not.toBeNull();
    expect(captured?.folder).toBe('');
    expect(captured?.title).toBe('Comprar leche');
    expect(captured?.body).toBe('# Comprar leche\n\ny pan\n');
    expect(captured?.deleted).toBe(false);
    expect(captureTitleFromText('# Ideas\nuna cosa')).toBe('Ideas');
    expect(captureBodyFromText('# Ideas\nuna cosa')).toBe('# Ideas\nuna cosa\n');
  });

  it('saves a captured note without changing the open note or creating Inbox', () => {
    const current = createNote('Guía rápida', [], '# Guía rápida\n\nHola\n');
    const session = emptySession([current]);
    const before = liveNoteCount(session);
    const saved = saveQuickCapture(session, 'Llamar al banco');
    expect(liveNoteCount(saved)).toBe(before + 1);
    expect(saved.currentId).toBe(current.id);
    const created = liveNotes(saved.notes).find((note) => note.id !== current.id);
    expect(created?.folder).toBe('');
    expect(created?.title).toBe('Llamar al banco');
    expect(created?.body).toContain('Llamar al banco');
    expect(saved.notes.some((note) => note.id === 'inbox' || note.title === 'Inbox')).toBe(false);
  });

  it('creates nothing when capture is cancelled or submitted empty', () => {
    const current = createNote('Guía rápida', [], '# Guía rápida\n');
    const session = emptySession([current]);
    expect(isBlankCapture('   \n')).toBe(true);
    expect(createCapturedNote('  \n\t', session.notes)).toBeNull();
    expect(liveNoteCount(saveQuickCapture(session, '   '))).toBe(1);
    expect(liveNoteCount(cancelQuickCapture(session))).toBe(1);
  });

  it('does not create or route to a special Inbox note', () => {
    expect('findInbox' in notesApi).toBe(false);
    expect('appendInboxEntry' in notesApi).toBe(false);
    expect(starterNotes().some((note) => note.id === 'inbox' || note.title === 'Inbox')).toBe(false);
    expect(starterNotes().some((note) => note.body.includes('[[Inbox]]'))).toBe(false);
    expect(isLegacyInboxHash('#/inbox')).toBe(true);
    expect(isLegacyInboxHash('#/n/inbox')).toBe(false);
    const items = switcherItems(liveNotes(starterNotes()), [], '');
    expect(items.some((item) => item.kind === 'capture')).toBe(true);
    expect(items.some((item) => item.title === 'Inbox')).toBe(false);
  });
});
