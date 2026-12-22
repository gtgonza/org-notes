import { describe, expect, it } from 'vitest';
import { createNote, createQuickCaptureNote, liveNotes } from './notes';
import { isLegacyInboxHash } from './routes';
import { starterNotes } from './starter';
import { switcherItems } from './switcher';
import * as notesApi from './notes';

describe('captura rápida', () => {
  it('creates a blank note in Sin sección', () => {
    const existing = [createNote('Otra', [], '# Otra\n', 'Estudio')];
    const captured = createQuickCaptureNote(existing);
    expect(captured.folder).toBe('');
    expect(captured.title).toBe('Nueva nota');
    expect(captured.body).toBe('# Nueva nota\n\n');
    expect(captured.deleted).toBe(false);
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
