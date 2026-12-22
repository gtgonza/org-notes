import { describe, expect, it } from 'vitest';
import type { Note } from '../types';
import { hierarchicalSectionItems } from './folderUi';
import { browseSectionFromBreadcrumb } from './sectionNav';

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

describe('breadcrumb section navigation', () => {
  it('selects the target section without mutating the current note folder', () => {
    const current = note({
      id: 'politica',
      title: 'ENAP - Política financiera',
      slug: 'enap-politica-financiera',
      folder: 'Trabajo/2026/ENAP/Política Financiera',
      body: '# ENAP - Política financiera\n',
    });
    const originalFolder = current.folder;
    const result = browseSectionFromBreadcrumb(current, 'Estudio', {
      collapsedFolders: ['Estudio', 'Trabajo'],
      sidebarCollapsed: true,
    });

    expect(result.note).toBe(current);
    expect(result.note.folder).toBe(originalFolder);
    expect(result.note.folder).toBe('Trabajo/2026/ENAP/Política Financiera');
    expect(current.folder).toBe('Trabajo/2026/ENAP/Política Financiera');
    expect(result.selectedFolder).toBe('Estudio');
    expect(result.collapsedFolders).toEqual(['Trabajo']);
    expect(result.sidebarCollapsed).toBe(false);
    expect(result.revealSidebar).toBe(true);
  });

  it('expands nested parents when browsing a subsection and keeps Sin sección reachable', () => {
    const current = note({
      id: 'inbox',
      title: 'Inbox',
      folder: '',
      body: '# Inbox\n',
    });
    const nested = browseSectionFromBreadcrumb(current, 'Trabajo/2026/ENAP', {
      collapsedFolders: ['Trabajo', 'Trabajo/2026', 'Estudio'],
      sidebarCollapsed: false,
    });
    expect(nested.note.folder).toBe('');
    expect(nested.selectedFolder).toBe('Trabajo/2026/ENAP');
    expect(nested.collapsedFolders).toEqual(['Estudio']);

    const unfiled = browseSectionFromBreadcrumb(current, '', {
      collapsedFolders: [''],
      sidebarCollapsed: true,
    });
    expect(unfiled.note.folder).toBe('');
    expect(unfiled.selectedFolder).toBe('');
    expect(unfiled.collapsedFolders).toEqual([]);
  });
});

describe('section menu order', () => {
  it('lists Sin sección first, then sections and subsections in hierarchical order', () => {
    expect(
      hierarchicalSectionItems([
        'Trabajo/2026/ENAP/Política Financiera',
        'Estudio',
        'Trabajo',
        'Trabajo/2026',
        'Trabajo/2026/ENAP',
      ]).map((item) => item.value),
    ).toEqual([
      '',
      'Estudio',
      'Trabajo',
      'Trabajo/2026',
      'Trabajo/2026/ENAP',
      'Trabajo/2026/ENAP/Política Financiera',
    ]);
  });
});
