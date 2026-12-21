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
import { treeFromEntries } from './github';
import { createNote } from './notes';
import { encodeGithubPath, notePath, parseNotePath } from './paths';
import { searchNotes } from './search';
import { planSync } from './sync';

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
  it('maps notes to github subfolders and parses nested markdown paths', () => {
    expect(notePath({ slug: 'inbox', folder: '' })).toBe('inbox.md');
    expect(notePath({ slug: 'econometria', folder: 'Estudio' })).toBe('Estudio/econometria.md');
    expect(parseNotePath('Trabajo/tarifas.md')).toEqual({
      folder: 'Trabajo',
      slug: 'tarifas',
      path: 'Trabajo/tarifas.md',
    });
    expect(encodeGithubPath('Estudio/Mínimos cuadrados.md')).toContain('Estudio/');
  });

  it('lists nested markdown files from a recursive github tree', () => {
    const tree = treeFromEntries([
      { path: 'inbox.md', type: 'blob', sha: '1' },
      { path: 'Estudio', type: 'tree', sha: '2' },
      { path: 'Estudio/econometria.md', type: 'blob', sha: '3' },
      { path: 'Estudio/.gitkeep', type: 'blob', sha: '4' },
      { path: 'README.md', type: 'blob', sha: '5' },
      { path: '.org-notes.json', type: 'blob', sha: '6' },
    ]);
    expect(tree.files.map((file) => file.path).sort()).toEqual(['Estudio/econometria.md', 'README.md', 'inbox.md']);
    expect(tree.folders).toContain('Estudio');
    expect(tree.gitkeeps[0]?.folder).toBe('Estudio');
    expect(tree.metadataSha).toBe('6');
    expect(tree.files.some((file) => file.path === '.org-notes.json')).toBe(false);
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
    expect(created.slug).toBe('nueva-nota');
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

describe('folder-aware sync planning', () => {
  it('pulls nested remote notes and pushes a local folder move', () => {
    const local = [
      note({
        id: 'tarifas',
        title: 'Tarifas',
        slug: 'tarifas',
        folder: 'Trabajo',
        body: '# Tarifas\n',
        githubSha: 'abc',
        lastSyncedPath: 'tarifas.md',
        lastSyncedBody: '# Tarifas\n',
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'tarifas',
        folder: '',
        path: 'tarifas.md',
        sha: 'abc',
        title: 'Tarifas',
        body: '# Tarifas\n',
        updated: null,
        created: null,
      },
      {
        slug: 'econometria',
        folder: 'Estudio',
        path: 'Estudio/econometria.md',
        sha: 'def',
        title: 'Econometría',
        body: '# Econometría\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.pull.map((item) => item.path)).toEqual(['Estudio/econometria.md']);
    expect(plan.push.map((item) => item.slug)).toEqual(['tarifas']);
    expect(plan.conflicts).toHaveLength(0);
  });

  it('still syncs a flat repository of root markdown files', () => {
    const local = [
      note({
        id: 'nueva',
        title: 'Nueva',
        body: '# Nueva\n',
        githubSha: null,
        lastSyncedBody: null,
        lastSyncedTitle: null,
        lastSyncedPath: null,
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'inbox',
        folder: '',
        path: 'inbox.md',
        sha: 'abc',
        title: 'Inbox',
        body: '# Inbox\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.pull.map((item) => item.slug)).toEqual(['inbox']);
    expect(plan.push.map((item) => item.slug)).toEqual(['nueva']);
  });
});
