import { describe, expect, it } from 'vitest';
import { assignNoteSlugs, createNote, findNoteByRoute } from './notes';
import { filenameForSlug, titleSlug } from './slug';
import type { Note } from '../types';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    folder: '',
    created: partial.created ?? '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: null,
    lastSyncedBody: partial.body,
    lastSyncedTitle: partial.title,
    lastSyncedUpdated: '2026-01-01T00:00:00.000Z',
    lastSyncedPath: `${partial.slug ?? partial.id}.md`,
    ...partial,
  };
}

describe('title slug generation', () => {
  it('normalizes accents, spaces, and punctuation from the note title', () => {
    expect(titleSlug('ENAP - Política financiera', 'nueva-nota-4')).toBe('enap-politica-financiera');
    expect(titleSlug('  Mínimos cuadrados  ', 'ols')).toBe('minimos-cuadrados');
    expect(titleSlug('***', 'nueva-nota-4')).toBe('nueva-nota-4');
  });

  it('keeps ids stable and appends -2, -3 when titles collide', () => {
    const notes = assignNoteSlugs([
      note({ id: 'nueva-nota-4', title: 'ENAP', body: '# ENAP\n', slug: 'nueva-nota-4', created: '2026-01-01T00:00:00.000Z' }),
      note({ id: 'otra', title: 'ENAP', body: '# ENAP\n', slug: 'enap', created: '2026-01-02T00:00:00.000Z' }),
      note({ id: 'tercera', title: 'ENAP', body: '# ENAP\n', slug: 'enap-2', created: '2026-01-03T00:00:00.000Z' }),
    ]);
    expect(notes.map((item) => item.id)).toEqual(['nueva-nota-4', 'otra', 'tercera']);
    expect(notes.map((item) => item.slug)).toEqual(['enap', 'enap-2', 'enap-3']);
    expect(filenameForSlug(notes[0]!.slug)).toBe('enap.md');
  });

  it('creates a new note whose id stays independent from later title slugs', () => {
    const created = createNote('Nueva nota', []);
    expect(created.id).toBe('nueva-nota');
    const renamed = assignNoteSlugs([{ ...created, title: 'ENAP - Política financiera' }]);
    expect(renamed[0]?.id).toBe('nueva-nota');
    expect(renamed[0]?.slug).toBe('enap-politica-financiera');
  });
});

describe('legacy id route fallback', () => {
  it('matches a clean slug first and still opens a legacy id URL', () => {
    const notes = [
      note({ id: 'nueva-nota-4', title: 'ENAP - Política financiera', slug: 'enap-politica-financiera', body: '# ENAP\n' }),
      note({ id: 'inbox', title: 'Inbox', slug: 'inbox', body: '# Inbox\n' }),
    ];
    expect(findNoteByRoute(notes, 'enap-politica-financiera')?.id).toBe('nueva-nota-4');
    expect(findNoteByRoute(notes, 'nueva-nota-4')?.id).toBe('nueva-nota-4');
    expect(findNoteByRoute(notes, 'inbox')?.slug).toBe('inbox');
  });
});
