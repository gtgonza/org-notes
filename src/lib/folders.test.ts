import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import {
  createFolder,
  deleteFolder,
  folderNoteCount,
  moveNoteToFolder,
  renameFolder,
} from './folders';
import { zipEntriesForNotes } from './export';
import { canCreateSubsection, sectionLabel, topLevelSections } from './folderUi';
import { createNote } from './notes';
import { encodeGithubPath, notePath, parseNotePath } from './paths';
import { searchNotes } from './search';
import { mergeWorkspaceState } from './firestoreMerge';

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

describe('folder paths', () => {
  it('maps notes to nested folders and parses nested markdown paths', () => {
    expect(notePath({ slug: 'inbox', folder: '' })).toBe('inbox.md');
    expect(notePath({ slug: 'econometria', folder: 'Estudio' })).toBe('Estudio/econometria.md');
    expect(parseNotePath('Trabajo/tarifas.md')).toEqual({
      folder: 'Trabajo',
      slug: 'tarifas',
      path: 'Trabajo/tarifas.md',
    });
    expect(encodeGithubPath('Estudio/Mínimos cuadrados.md')).toContain('Estudio/');
  });

});

describe('folder organization', () => {
  it('creates folders, moves notes, and keeps notes when deleting a folder', () => {
    const folders = [createFolder('Estudio', [])];
    const notes = [
      createNote('Inbox', [], '# Inbox\n'),
      createNote('OLS', [], '# OLS\n', 'Estudio'),
    ];
    expect(notes[1].folder).toBe('Estudio');
    expect(folderNoteCount(notes, 'Estudio')).toBe(1);

    const moved = moveNoteToFolder(notes[0], 'Estudio', notes);
    expect(moved.folder).toBe('Estudio');
    expect(notePath(moved)).toBe('Estudio/inbox.md');

    const renamed = renameFolder(folders, [moved, notes[1]], 'Estudio', 'Estudio avanzado');
    expect(renamed.folders[0].path).toBe('Estudio avanzado');
    expect(renamed.notes.every((item) => item.folder === 'Estudio avanzado')).toBe(true);

    const deleted = deleteFolder(renamed.folders, renamed.notes, 'Estudio avanzado', 'root');
    expect(deleted.notes.every((item) => item.folder === '')).toBe(true);
    expect(deleted.folders.every((item) => item.deleted)).toBe(true);
  });

  it('treats top-level folders as notebook sections', () => {
    const folders = [
      { path: 'Estudio', created: '', updated: '', deleted: false, dirty: false, githubSha: null },
      { path: 'Estudio/Cálculo', created: '', updated: '', deleted: false, dirty: false, githubSha: null },
      { path: 'Trabajo', created: '', updated: '', deleted: false, dirty: false, githubSha: null },
    ];
    expect(topLevelSections(folders).map((folder) => folder.path)).toEqual(['Estudio', 'Trabajo']);
    expect(sectionLabel('')).toBe('Sin sección');
    expect(canCreateSubsection('Estudio')).toBe(true);
    expect(canCreateSubsection('Estudio/Cálculo')).toBe(true);
  });

  it('creates a note inside a folder with a folder-local slug', () => {
    const existing = [note({ id: 'nota', title: 'Nota', body: '# Nota\n', slug: 'nueva-nota', folder: '' })];
    const created = createNote('Nueva nota', existing, undefined, 'Trabajo');
    expect(created.folder).toBe('Trabajo');
    expect(created.slug).toBe('nueva-nota-2');
    expect(created.id).not.toBe('nota');
  });
});

describe('folder-aware search and export', () => {
  it('searches title, headings, tags, folder path and body across folders', () => {
    const notes = [
      note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n\nCaptura rápida\n', folder: '' }),
      note({
        id: 'ols',
        title: 'Mínimos cuadrados',
        slug: 'minimos-cuadrados',
        folder: 'Estudio',
        body: '# Mínimos cuadrados\n\n## El estimador OLS\n\nproyección #econometria\n',
      }),
      note({
        id: 'tarifas',
        title: 'Tarifas',
        folder: 'Trabajo',
        body: '# Tarifas\n\nRevisar contrato\n',
      }),
    ];

    expect(searchNotes(notes, 'mínimos')[0].note.id).toBe('ols');
    expect(searchNotes(notes, 'estimador')[0].reason).toBe('Encabezado');
    expect(searchNotes(notes, 'econometria')[0].reason).toBe('Etiqueta');
    expect(searchNotes(notes, 'trabajo')[0].note.folder).toBe('Trabajo');
    expect(searchNotes(notes, 'trabajo')[0].reason).toBe('Carpeta');
    expect(searchNotes(notes, 'contrato')[0].note.id).toBe('tarifas');
    expect(searchNotes(notes, 'proyeccion')[0].reason).toBe('Texto');
  });

  it('exports zip entries with folder structure', () => {
    const entries = zipEntriesForNotes([
      note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', folder: '' }),
      note({ id: 'ols', title: 'OLS', slug: 'econometria', body: '# OLS\n', folder: 'Estudio' }),
    ]);
    expect(entries.map((entry) => entry.path).sort()).toEqual(['Estudio/econometria.md', 'inbox.md']);
  });
});

describe('folder-aware cloud merge', () => {
  it('pulls nested remote notes and uploads a local folder move', () => {
    const local = [
      note({
        id: 'tarifas',
        title: 'Tarifas',
        slug: 'tarifas',
        folder: 'Trabajo',
        body: '# Tarifas\n',
        updated: '2026-01-04T00:00:00.000Z',
        dirty: true,
      }),
    ];
    const remote = [
      {
        id: 'tarifas',
        slug: 'tarifas',
        folder: '',
        title: 'Tarifas',
        body: '# Tarifas\n',
        created: '2026-01-01T00:00:00.000Z',
        updated: '2026-01-02T00:00:00.000Z',
        deleted: false,
      },
      {
        id: 'econometria',
        slug: 'econometria',
        folder: 'Estudio',
        title: 'Econometría',
        body: '# Econometría\n',
        created: '2026-01-01T00:00:00.000Z',
        updated: '2026-01-03T00:00:00.000Z',
        deleted: false,
      },
    ];
    const merged = mergeWorkspaceState(
      local,
      remote,
      [],
      [],
      {
        version: 1,
        updated: '2026-01-01T00:00:00.000Z',
        sectionColors: {},
        pinnedNotes: [],
        pinnedFolders: [],
        emptyFolders: [],
      },
      null,
    );
    expect(merged.notes.find((item) => item.id === 'econometria')?.folder).toBe('Estudio');
    expect(merged.noteUploads.map((item) => item.id)).toEqual(['tarifas']);
  });
});
