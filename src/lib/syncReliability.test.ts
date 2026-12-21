import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Folder, GithubSettings, Note } from '../types';
import { AutoSyncEngine, AUTO_STRUCTURAL_DEBOUNCE_MS } from './autoSync';
import { deleteFolder } from './folders';
import { serializeNoteFile } from './frontmatter';
import { commitTreeChanges } from './github';
import { createMockGithub, installMockGithub } from './mockGithub';
import { emptyMetadata, parseMetadata, serializeMetadata } from './orgNotesMeta';
import { runGithubSync } from './sync';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: partial.githubSha ?? 'sha-local',
    lastSyncedBody: partial.lastSyncedBody ?? partial.body,
    lastSyncedTitle: partial.lastSyncedTitle ?? partial.title,
    lastSyncedUpdated: '2026-01-01T00:00:00.000Z',
    lastSyncedPath: partial.lastSyncedPath ?? `${partial.slug ?? partial.id}.md`,
    ...partial,
  };
}

function folder(path: string, partial: Partial<Folder> = {}): Folder {
  return {
    path,
    created: 't',
    updated: 't',
    deleted: false,
    dirty: false,
    githubSha: null,
    ...partial,
  };
}

function github(): GithubSettings {
  return { repo: 'gtgonza/notas-privadas', branch: 'main', token: 'token', autoSync: true };
}

function noteFile(title: string, body: string): string {
  return serializeNoteFile({ title, created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' }, body);
}

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('github deletion safety', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not send sha:null deletions for paths missing from the remote tree', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': '# Inbox\n' },
    });
    installMockGithub(mock);
    await expect(
      commitTreeChanges({
        repo: 'gtgonza/notas-privadas',
        branch: 'main',
        token: 'token',
        message: 'Sincronizar notas',
        changes: [
          { path: 'inbox.md', content: '# Inbox\neditado\n' },
          { path: '2026/.gitkeep', content: null },
        ],
      }),
    ).resolves.toMatchObject({ commitSha: expect.any(String) });
    expect(mock.files.get('inbox.md')?.content).toContain('editado');
    expect(mock.files.has('2026/.gitkeep')).toBe(false);
  });

  it('keeps a remotely stored section deleted across two syncs', async () => {
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\n'),
        '2026/.gitkeep': '\n',
        '.org-notes.json': serializeMetadata({
          ...emptyMetadata(),
          emptyFolders: ['2026'],
          sectionColors: { '2026': '#6b7c5a' },
          pinnedFolders: ['2026'],
        }),
      },
    });
    installMockGithub(mock);
    const localNotes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\n',
        githubSha: mock.files.get('inbox.md')!.sha,
      }),
    ];
    const deleted = deleteFolder([folder('2026', { githubSha: mock.files.get('2026/.gitkeep')!.sha })], localNotes, '2026');
    const first = await runGithubSync({
      notes: deleted.notes,
      folders: deleted.folders,
      metadata: emptyMetadata(),
      metadataDirty: true,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(first.folders.some((item) => item.path === '2026' && !item.deleted)).toBe(false);
    expect(mock.files.has('2026/.gitkeep')).toBe(false);
    const written = parseMetadata(mock.files.get('.org-notes.json')?.content ?? '');
    expect(written?.emptyFolders ?? []).not.toContain('2026');
    expect(written?.pinnedFolders ?? []).not.toContain('2026');
    expect(written?.sectionColors['2026']).toBeUndefined();

    const second = await runGithubSync({
      notes: first.notes,
      folders: first.folders,
      metadata: first.metadata,
      lastSyncedMetadata: first.metadata,
      lastMetadataSha: first.metadataSha,
      metadataDirty: false,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(second.folders.some((item) => item.path === '2026')).toBe(false);
    expect(mock.files.has('2026/.gitkeep')).toBe(false);
    expect([...mock.files.keys()].some((path) => path.startsWith('2026'))).toBe(false);
  });

  it('deletes a section created locally and removed before the first push without a 422', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\n') },
    });
    installMockGithub(mock);
    const created = folder('2026', { dirty: true });
    const deleted = deleteFolder([created], [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\n',
        githubSha: mock.files.get('inbox.md')!.sha,
      }),
    ], '2026');
    const first = await runGithubSync({
      notes: deleted.notes,
      folders: deleted.folders,
      metadata: emptyMetadata(),
      metadataDirty: true,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(first.folders.some((item) => item.path === '2026')).toBe(false);
    expect(mock.files.has('2026/.gitkeep')).toBe(false);

    const second = await runGithubSync({
      notes: first.notes,
      folders: first.folders,
      metadata: first.metadata,
      metadataDirty: false,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(second.folders.some((item) => item.path === '2026')).toBe(false);
  });

  it('retries a non-fast-forward conflict and keeps both local and remote changes', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\nbase\n') },
      conflictOnce: true,
    });
    installMockGithub(mock);
    const result = await runGithubSync({
      notes: [
        note({
          id: 'inbox',
          title: 'Inbox',
          body: '# Inbox\nlocal\n',
          githubSha: mock.files.get('inbox.md')!.sha,
          lastSyncedBody: '# Inbox\nbase\n',
          dirty: true,
        }),
      ],
      folders: [],
      metadata: emptyMetadata(),
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(result.conflicts).toHaveLength(0);
    expect(mock.files.get('inbox.md')?.content).toContain('local');
    expect(mock.files.has('conflicto-remoto.md')).toBe(true);
    expect(result.notes.some((item) => item.slug === 'conflicto-remoto' || item.title === 'Remoto')).toBe(true);
  });

  it('deletes one note without removing unrelated notes or folders', async () => {
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\n'),
        'Estudio/ols.md': noteFile('OLS', '# OLS\n'),
        'Trabajo/.gitkeep': '\n',
      },
    });
    installMockGithub(mock);
    const result = await runGithubSync({
      notes: [
        note({
          id: 'inbox',
          title: 'Inbox',
          body: '# Inbox\n',
          githubSha: mock.files.get('inbox.md')!.sha,
          deleted: true,
          dirty: true,
        }),
        note({
          id: 'ols',
          title: 'OLS',
          slug: 'ols',
          folder: 'Estudio',
          body: '# OLS\n',
          githubSha: mock.files.get('Estudio/ols.md')!.sha,
          lastSyncedPath: 'Estudio/ols.md',
        }),
      ],
      folders: [folder('Estudio'), folder('Trabajo', { githubSha: mock.files.get('Trabajo/.gitkeep')!.sha })],
      metadata: { ...emptyMetadata(), emptyFolders: ['Trabajo'] },
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(mock.files.has('inbox.md')).toBe(false);
    expect(mock.files.get('Estudio/ols.md')?.content).toContain('OLS');
    expect(mock.files.has('Trabajo/.gitkeep')).toBe(true);
    expect(result.notes.find((item) => item.id === 'ols')?.deleted).toBe(false);
    expect(result.folders.some((item) => item.path === 'Estudio' && !item.deleted)).toBe(true);
    expect(result.folders.some((item) => item.path === 'Trabajo' && !item.deleted)).toBe(true);
  });
});

describe('serialized automatic sync', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serializes rapid edits and structural actions without overlapping pushes', async () => {
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\nbase\n'),
        'guia.md': noteFile('Guía', '# Guía\nbase\n'),
      },
      delayMs: 15,
    });
    installMockGithub(mock);
    let notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nbase\n',
        githubSha: mock.files.get('inbox.md')!.sha,
      }),
      note({
        id: 'guia',
        title: 'Guía',
        body: '# Guía\nbase\n',
        githubSha: mock.files.get('guia.md')!.sha,
      }),
    ];
    let folders: Folder[] = [];
    const engine = new AutoSyncEngine(
      {
        getSnapshot: () => ({
          notes,
          folders,
          metadata: emptyMetadata(),
          github: github(),
          skipNoteIds: [],
        }),
        applyResult: (result) => {
          notes = result.notes;
          folders = result.folders;
        },
        onState: () => undefined,
        isOnline: () => true,
      },
      { debounceMs: 20, structuralDebounceMs: AUTO_STRUCTURAL_DEBOUNCE_MS },
    );
    engine.start();
    await engine.syncNow();
    notes = notes.map((item) =>
      item.id === 'inbox' ? { ...item, body: '# Inbox\nuno\n', dirty: true, updated: '2026-01-02T00:00:00.000Z' } : item,
    );
    engine.notifyLocalChange();
    folders = [folder('2026', { dirty: true })];
    engine.notifyStructuralChange();
    notes = notes.map((item) =>
      item.id === 'guia' ? { ...item, body: '# Guía\ndos\n', dirty: true, updated: '2026-01-02T00:00:01.000Z' } : item,
    );
    engine.notifyLocalChange();
    await engine.syncNow();
    expect(mock.maxOverlappingWrites).toBeLessThanOrEqual(1);
    expect(mock.files.get('inbox.md')?.content).toContain('uno');
    expect(mock.files.get('guia.md')?.content).toContain('dos');
    expect(mock.files.has('2026/.gitkeep')).toBe(true);
    engine.stop();
  });
});
