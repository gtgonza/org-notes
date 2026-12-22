import { describe, expect, it } from 'vitest';
import type { Folder, Note } from '../types';
import {
  discardDraftNotes,
  draftsToDiscard,
  emptyDraftState,
  forgetDraft,
  isUntouchedBlankDraft,
  markDraftTouched,
  registerDraft,
  shouldDiscardDraft,
} from './drafts';
import { zipEntriesForNotes } from './export';
import { childSections, canCreateSubsection, sectionColor } from './folderUi';
import { createFolder, renameFolder, renamedFolderPath } from './folders';
import { duplicateNote } from './noteActions';
import { createNote } from './notes';
import { notePath } from './paths';
import { searchNotes } from './search';
import {
  dropFolderKeys,
  expandFolderPath,
  hasPinnedItems,
  remapFolderList,
  remapFolderRecord,
  toggleCollapsedPath,
  togglePinnedId,
} from './sidebarPrefs';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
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

function folder(path: string): Folder {
  return { path, created: path, updated: path, deleted: false, dirty: false, githubSha: null };
}

describe('empty note auto-discard', () => {
  it('treats a blank Nueva nota draft as untouched', () => {
    const draft = createNote('Nueva nota', []);
    expect(isUntouchedBlankDraft(draft)).toBe(true);
    expect(isUntouchedBlankDraft({ title: 'Nueva nota', body: '   \n' })).toBe(true);
    expect(isUntouchedBlankDraft({ title: 'Ideas', body: '# Nueva nota\n\n' })).toBe(false);
    expect(isUntouchedBlankDraft({ title: 'Nueva nota', body: '# Nueva nota\n\nHola' })).toBe(false);
    expect(isUntouchedBlankDraft({ title: 'Nueva nota', body: '# Nueva nota\n' })).toBe(true);
  });

  it('discards only untouched registered drafts', () => {
    const blank = createNote('Nueva nota', []);
    const kept = createNote('Nueva nota', [blank]);
    const existing = note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n' });
    let state = registerDraft(emptyDraftState(), blank.id);
    state = registerDraft(state, kept.id);
    state = markDraftTouched(state, kept.id);

    expect(shouldDiscardDraft(blank, state)).toBe(true);
    expect(shouldDiscardDraft(kept, state)).toBe(false);
    expect(shouldDiscardDraft(existing, state)).toBe(false);
    expect(draftsToDiscard([blank, kept, existing], state).map((item) => item.id)).toEqual([blank.id]);
    expect(discardDraftNotes([blank, kept, existing], [blank]).map((item) => item.id)).toEqual([kept.id, existing.id]);
  });

  it('never discards a draft after the user typed, even if the body is blank again', () => {
    const draft = createNote('Nueva nota', []);
    let state = registerDraft(emptyDraftState(), draft.id);
    state = markDraftTouched(state, draft.id);
    const emptied = { ...draft, title: 'Nueva nota', body: '# Nueva nota\n\n' };
    expect(shouldDiscardDraft(emptied, state)).toBe(false);
    expect(forgetDraft(state, draft.id).ids).toEqual([]);
  });
});

describe('nested collapsible sections', () => {
  it('lists only direct children so nested subsections can collapse independently', () => {
    const folders = [
      folder('Trabajo'),
      folder('Trabajo/ProyectoA'),
      folder('Trabajo/ProyectoA/Archivo'),
      folder('Estudio'),
    ];
    expect(childSections(folders, 'Trabajo').map((item) => item.path)).toEqual(['Trabajo/ProyectoA']);
    expect(childSections(folders, 'Trabajo/ProyectoA').map((item) => item.path)).toEqual(['Trabajo/ProyectoA/Archivo']);
    expect(canCreateSubsection('Trabajo/ProyectoA')).toBe(true);
  });

  it('toggles and expands collapse state, including Sin sección', () => {
    expect(toggleCollapsedPath([], '')).toEqual(['']);
    expect(toggleCollapsedPath(['', 'Trabajo'], 'Trabajo')).toEqual(['']);
    expect(expandFolderPath(['Trabajo', 'Trabajo/ProyectoA', 'Estudio'], 'Trabajo/ProyectoA')).toEqual(['Estudio']);
  });

  it('maps nested subsection notes to zip paths', () => {
    const nested = note({
      id: 'plan',
      title: 'Plan',
      slug: 'plan',
      folder: 'Trabajo/ProyectoA',
      body: '# Plan\n',
    });
    expect(notePath(nested)).toBe('Trabajo/ProyectoA/plan.md');
    expect(zipEntriesForNotes([nested]).map((entry) => entry.path)).toEqual(['Trabajo/ProyectoA/plan.md']);
  });
});

describe('pins and section colors', () => {
  it('stores custom colors and remaps them when a section is renamed', () => {
    const folders = [createFolder('Trabajo', [])];
    const renamed = renameFolder(folders, [], 'Trabajo', 'Oficina');
    const dest = renamedFolderPath(folders, renamed.folders, 'Trabajo');
    expect(dest).toBe('Oficina');
    expect(sectionColor('Trabajo', { Trabajo: '#4f7a72' })).toBe('#4f7a72');
    expect(remapFolderRecord({ Trabajo: '#4f7a72', 'Trabajo/ProyectoA': '#5c6f8a' }, 'Trabajo', dest)).toEqual({
      Oficina: '#4f7a72',
      'Oficina/ProyectoA': '#5c6f8a',
    });
    expect(dropFolderKeys({ Oficina: '#4f7a72', Estudio: '#6b7c5a' }, 'Oficina')).toEqual({ Estudio: '#6b7c5a' });
  });

  it('pins notes and folders and hides Destacadas when empty', () => {
    expect(togglePinnedId([], 'inbox')).toEqual(['inbox']);
    expect(togglePinnedId(['inbox'], 'inbox')).toEqual([]);
    expect(remapFolderList(['Trabajo', 'Trabajo/ProyectoA'], 'Trabajo', 'Oficina')).toEqual(['Oficina', 'Oficina/ProyectoA']);
    expect(hasPinnedItems([], [])).toBe(false);
    expect(hasPinnedItems(['inbox'], [])).toBe(true);
    expect(hasPinnedItems([], ['Estudio'])).toBe(true);
  });
});

describe('note actions and tag search', () => {
  it('duplicates a note in the same section', () => {
    const original = note({
      id: 'ols',
      title: 'Mínimos cuadrados',
      slug: 'minimos-cuadrados',
      folder: 'Estudio',
      body: '# Mínimos cuadrados\n\nOLS\n',
    });
    const copy = duplicateNote(original, [original]);
    expect(copy.folder).toBe('Estudio');
    expect(copy.title).toBe('Mínimos cuadrados (copia)');
    expect(copy.body).toContain('# Mínimos cuadrados (copia)');
    expect(copy.id).not.toBe(original.id);
  });

  it('finds notes by tag with or without a leading hash', () => {
    const notes = [
      note({
        id: 'ols',
        title: 'Mínimos cuadrados',
        folder: 'Estudio',
        body: '# Mínimos cuadrados\n\nRepaso #estudio\n',
      }),
    ];
    expect(searchNotes(notes, 'estudio')[0]?.note.id).toBe('ols');
    expect(searchNotes(notes, '#estudio')[0]?.note.id).toBe('ols');
    expect(searchNotes(notes, '#estudio')[0]?.reason).toBe('Etiqueta');
  });
});
