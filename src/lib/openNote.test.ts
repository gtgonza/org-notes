import { describe, expect, it } from 'vitest';
import { assignNoteSlugs, createNote, touchNote } from './notes';
import { titleFromBody } from './frontmatter';
import { titleSlug } from './slug';
import { draftsToDiscard, emptyDraftState, markDraftTouched, registerDraft } from './drafts';
import { memoryAfterNavigation, rememberOpenNote, resolveOpenNote, type OpenNoteMemory } from './openNote';
import type { Note } from '../types';

/**
 * Mirrors App: the route slug is React state that the sync effect updates to the
 * open note's slug after each render; the URL hash follows with replaceState.
 */
class EditorSession {
  notes: Note[];
  route: string;
  memory: OpenNoteMemory | null = null;
  hash: string;
  routeKind: 'note' | 'home' = 'note';

  constructor(notes: Note[], openId: string) {
    this.notes = assignNoteSlugs(notes);
    const open = this.notes.find((n) => n.id === openId)!;
    this.route = open.slug;
    this.hash = open.slug;
    this.memory = memoryAfterNavigation(this.notes, this.route);
  }

  /** One render pass plus the slug-sync effect. Returns the note shown (null = kicked out to the list). */
  render(): Note | null {
    const current = this.routeKind === 'note' ? resolveOpenNote(this.notes, this.route, this.memory) ?? null : null;
    this.memory = this.routeKind === 'note' && current ? rememberOpenNote(this.memory, current) : null;
    if (current) {
      const clean = current.slug || current.id;
      this.hash = clean;
      if (this.route !== clean) this.route = clean;
    }
    return current;
  }

  /** Simulates the editor emitting a new Markdown body (as TipTap does on each keystroke). */
  type(id: string, body: string): Note | null {
    const note = this.notes.find((n) => n.id === id)!;
    const touched = touchNote(note, { body, title: titleFromBody(body, '') });
    this.notes = assignNoteSlugs(this.notes.map((n) => (n.id === id ? touched : n)));
    this.render();
    // the effect may call setRoute, causing a second render
    return this.render();
  }

  navigate(slug: string | null) {
    this.routeKind = slug == null ? 'home' : 'note';
    if (slug != null) this.route = slug;
    this.memory = memoryAfterNavigation(this.notes, slug);
    return this.render();
  }
}

const bullet = '\n\n- Ver las inversiones más importantes (usar regla 80/20)\n';

describe('Backspace in the title keeps the same note open', () => {
  it('erases "Nueva nota" character by character from the end, down to empty, and types a new title', () => {
    const other = createNote('Otra nota', []);
    const draft = createNote('Nueva nota', [other]);
    const session = new EditorSession([other, draft], draft.id);
    const id = draft.id;
    const titles = ['Nueva not', 'Nueva no', 'Nueva n', 'Nueva ', 'Nueva', 'Nuev', 'Nue', 'Nu', 'N', ''];
    for (const title of titles) {
      const shown = session.type(id, '# ' + title + bullet);
      expect(shown?.id, 'after title became "' + title + '"').toBe(id);
      expect(shown?.body).toContain('regla 80/20');
      expect(session.hash).toBe(shown!.slug || id);
    }
    expect(session.hash).toBe(id);
    for (const title of ['P', 'Pl', 'Plan']) {
      expect(session.type(id, '# ' + title + bullet)?.id).toBe(id);
    }
    expect(session.hash).toBe('plan');
  });

  it('erases from the middle of the title (cursor at "Nu|eva nota")', () => {
    const draft = createNote('Nueva nota', []);
    const session = new EditorSession([draft], draft.id);
    for (const title of ['Neva nota', 'Nva nota', 'Na nota', 'N nota', ' nota', 'nota', 'ota', 'ta', 'a', '']) {
      expect(session.type(draft.id, '#' + title + bullet)?.id).toBe(draft.id);
    }
    // extra Backspace presses on an empty title
    for (let i = 0; i < 3; i += 1) {
      expect(session.type(draft.id, '#' + bullet)?.id).toBe(draft.id);
    }
  });

  it('keeps the note open when another note takes over its old slug', () => {
    const a = { ...createNote('Nueva nota', []), created: '2026-01-01T00:00:00.000Z' };
    const b = { ...createNote('Nueva nota', [a]), created: '2026-01-02T00:00:00.000Z' };
    expect(a.slug).toBe('nueva-nota');
    expect(b.slug).toBe('nueva-nota-2');
    const session = new EditorSession([a, b], b.id);
    // b becomes "Nueva nota" -> slug stays nueva-nota-2? no: title unchanged
    expect(session.type(b.id, '#Nueva not' + bullet)?.id).toBe(b.id);
    // b is renamed to "Nueva"; its previous slug nueva-not is freed
    expect(session.type(b.id, '#Nueva' + bullet)?.id).toBe(b.id);
    expect(session.type(b.id, '#N' + bullet)?.id).toBe(b.id);
    expect(session.type(b.id, '#' + bullet)?.id).toBe(b.id);
  });

  it('prefers the open note when its stale route slug is now owned by another note', () => {
    const a: Note = { ...createNote('Alpha', []), id: 'a', slug: 'beta-old', title: 'Beta old' };
    const b: Note = { ...createNote('Beta', []), id: 'b', slug: 'beta', title: 'Beta' };
    const memory = { id: 'b', keys: ['beta-old', 'beta', 'b'] };
    expect(resolveOpenNote([a, b], 'beta-old', memory)?.id).toBe('b');
    // without memory (fresh navigation) the slug owner wins
    expect(resolveOpenNote([a, b], 'beta-old', null)?.id).toBe('a');
  });

  it('still follows real navigation to another note, home, and unknown slugs', () => {
    const a = createNote('Alpha', []);
    const b = createNote('Beta', [a]);
    const session = new EditorSession([a, b], a.id);
    session.type(a.id, '#Alph' + bullet);
    expect(session.navigate(b.slug)?.id).toBe(b.id);
    expect(session.navigate(null)).toBeNull();
    session.routeKind = 'note';
    expect(session.navigate('does-not-exist')).toBeNull();
  });

  it('opens legacy id URLs', () => {
    const a: Note = { ...createNote('Nueva nota', []), title: 'Renamed', slug: 'renamed' };
    expect(memoryAfterNavigation([a], a.id)?.id).toBe(a.id);
    expect(resolveOpenNote([a], a.id, null)?.id).toBe(a.id);
  });

  it('drops a remembered note that was deleted', () => {
    const a: Note = { ...createNote('Alpha', []), deleted: true };
    expect(resolveOpenNote([a], 'alpha', { id: a.id, keys: ['alpha'] })).toBeUndefined();
  });
});

describe('slug edge cases while editing', () => {
  it('falls back to the stable id for empty or symbol-only titles', () => {
    expect(titleSlug('', 'nueva-nota')).toBe('nueva-nota');
    expect(titleSlug('   ', 'nueva-nota')).toBe('nueva-nota');
    expect(titleSlug('¿?', 'nueva-nota')).toBe('nueva-nota');
    expect(titleSlug('N', 'nueva-nota')).toBe('n');
  });

  it('assigns the id as slug when the title is erased completely', () => {
    const draft = createNote('Nueva nota', []);
    const emptied = assignNoteSlugs([{ ...draft, title: '', body: '#' + bullet }]);
    expect(emptied[0]!.slug).toBe(draft.id);
  });
});

describe('draft auto-discard', () => {
  it('never discards the active draft even when its title is erased', () => {
    const draft = createNote('Nueva nota', []);
    const state = registerDraft(emptyDraftState(), draft.id);
    const blank = { ...draft, title: 'Sin título', body: '#\n\n' };
    expect(draftsToDiscard([blank], state, draft.id)).toEqual([]);
    const touched = markDraftTouched(state, draft.id);
    expect(draftsToDiscard([blank], touched)).toEqual([]);
  });
});
