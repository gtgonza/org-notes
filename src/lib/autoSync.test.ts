import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Folder, GithubSettings, Note, OrgNotesMetadata } from '../types';
import { AutoSyncEngine, AUTO_PUSH_DEBOUNCE_MS, nextBackoffMs, shouldRetrySyncError } from './autoSync';
import { serializeNoteFile } from './frontmatter';
import { GithubError } from './github';
import { createMockGithub, installMockGithub } from './mockGithub';
import { emptyMetadata, serializeMetadata } from './orgNotesMeta';
import { planSync, runGithubSync } from './sync';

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

function github(partial: Partial<GithubSettings> = {}): GithubSettings {
  return { repo: 'gtgonza/notas-privadas', branch: 'main', token: 'token', autoSync: true, ...partial };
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

function noteFile(title: string, body: string): string {
  return serializeNoteFile({ title, created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:00.000Z' }, body);
}

describe('sync planning extras', () => {
  it('detects a conflict only when the same note changed on both sides', () => {
    const local = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nlocal\n',
        githubSha: 'old',
        lastSyncedBody: '# Inbox\nbase\n',
        dirty: true,
      }),
      note({
        id: 'guia',
        title: 'Guía',
        body: '# Guía\nlocal\n',
        githubSha: 'guia-sha',
        lastSyncedBody: '# Guía\nbase\n',
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'inbox',
        folder: '',
        path: 'inbox.md',
        sha: 'new',
        title: 'Inbox',
        body: '# Inbox\nremoto\n',
        updated: null,
        created: null,
      },
      {
        slug: 'guia',
        folder: '',
        path: 'guia.md',
        sha: 'guia-sha',
        title: 'Guía',
        body: '# Guía\nbase\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.conflicts.map((item) => item.noteId)).toEqual(['inbox']);
    expect(plan.push.map((item) => item.id)).toEqual(['guia']);
  });
});

describe('github sync engine', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('pulls remote note changes that do not collide with local edits', async () => {
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\nremoto\n'),
        'guia.md': noteFile('Guía', '# Guía\nbase\n'),
      },
    });
    installMockGithub(mock);
    const inboxSha = mock.files.get('inbox.md')!.sha;
    const guiaSha = mock.files.get('guia.md')!.sha;
    const result = await runGithubSync({
      notes: [
        note({
          id: 'inbox',
          title: 'Inbox',
          body: '# Inbox\nbase\n',
          githubSha: 'stale-inbox',
          lastSyncedBody: '# Inbox\nbase\n',
        }),
        note({
          id: 'guia',
          title: 'Guía',
          body: '# Guía\nlocal\n',
          githubSha: guiaSha,
          lastSyncedBody: '# Guía\nbase\n',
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
    expect(result.notes.find((item) => item.id === 'inbox')?.body).toContain('remoto');
    expect(mock.files.get('guia.md')?.content).toContain('local');
    expect(inboxSha).toBeTruthy();
  });

  it('surfaces a conflict when the same note changed locally and remotely', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\nremoto\n') },
    });
    installMockGithub(mock);
    const result = await runGithubSync({
      notes: [
        note({
          id: 'inbox',
          title: 'Inbox',
          body: '# Inbox\nlocal\n',
          githubSha: 'old',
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
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.localBody).toContain('local');
    expect(result.conflicts[0]?.remoteBody).toContain('remoto');
    expect(mock.files.get('inbox.md')?.content).toContain('remoto');
  });

  it('writes colors, pins, and empty folders to .org-notes.json', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\n') },
    });
    installMockGithub(mock);
    const folders: Folder[] = [
      { path: 'Archivo', created: 't', updated: 't', deleted: false, dirty: true, githubSha: null },
    ];
    const metadata: OrgNotesMetadata = {
      ...emptyMetadata(),
      sectionColors: { Estudio: '#6b7c5a' },
      pinnedNotes: ['inbox'],
      pinnedFolders: ['Archivo'],
      emptyFolders: ['Archivo'],
    };
    const result = await runGithubSync({
      notes: [
        note({
          id: 'inbox',
          title: 'Inbox',
          body: '# Inbox\n',
          githubSha: mock.files.get('inbox.md')!.sha,
        }),
      ],
      folders,
      metadata,
      metadataDirty: true,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    const raw = mock.files.get('.org-notes.json')?.content ?? '';
    expect(raw).toContain('Estudio');
    expect(raw).toContain('inbox');
    expect(raw).toContain('Archivo');
    expect(result.metadata.pinnedNotes).toEqual(['inbox']);
    expect(mock.commits.at(-1)?.paths).toContain('.org-notes.json');
  });

  it('applies remote metadata when the local device has not customized it', async () => {
    const remoteMeta = serializeMetadata({
      ...emptyMetadata(),
      sectionColors: { Trabajo: '#9a5c3e' },
      pinnedNotes: ['inbox'],
      pinnedFolders: [],
      emptyFolders: [],
    });
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\n'),
        '.org-notes.json': remoteMeta,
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
        }),
      ],
      folders: [],
      metadata: emptyMetadata(),
      metadataDirty: false,
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
    });
    expect(result.metadata.sectionColors.Trabajo).toBe('#9a5c3e');
    expect(result.metadata.pinnedNotes).toEqual(['inbox']);
  });
});

describe('automatic sync controller', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('debounces rapid edits into a single batched push', async () => {
    const mock = createMockGithub({
      files: {
        'inbox.md': noteFile('Inbox', '# Inbox\nbase\n'),
        'guia.md': noteFile('Guía', '# Guía\nbase\n'),
      },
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
    const engine = new AutoSyncEngine({
      getSnapshot: () => ({
        notes,
        folders: [],
        metadata: emptyMetadata(),
        github: github(),
        skipNoteIds: [],
      }),
      applyResult: (result) => {
        notes = result.notes;
      },
      onState: () => undefined,
      isOnline: () => true,
    });
    engine.start();
    await vi.runOnlyPendingTimersAsync();
    const commitsAfterPull = mock.commits.length;

    notes = notes.map((item) =>
      item.id === 'inbox' ? { ...item, body: '# Inbox\nuno\n', dirty: true, updated: '2026-01-02T00:00:00.000Z' } : item,
    );
    engine.notifyLocalChange();
    notes = notes.map((item) =>
      item.id === 'guia' ? { ...item, body: '# Guía\ndos\n', dirty: true, updated: '2026-01-02T00:00:01.000Z' } : item,
    );
    engine.notifyLocalChange();
    await vi.advanceTimersByTimeAsync(AUTO_PUSH_DEBOUNCE_MS - 50);
    expect(mock.commits.length).toBe(commitsAfterPull);
    await vi.advanceTimersByTimeAsync(60);
    await Promise.resolve();
    expect(mock.files.get('inbox.md')?.content).toContain('uno');
    expect(mock.files.get('guia.md')?.content).toContain('dos');
    expect(mock.commits.length).toBe(commitsAfterPull + 1);
    engine.stop();
  });

  it('keeps dirty local changes while offline and syncs when connectivity returns', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\nbase\n') },
    });
    installMockGithub(mock);
    let online = false;
    let notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nlocal\n',
        githubSha: mock.files.get('inbox.md')!.sha,
        lastSyncedBody: '# Inbox\nbase\n',
        dirty: true,
      }),
    ];
    const states: string[] = [];
    const engine = new AutoSyncEngine({
      getSnapshot: () => ({
        notes,
        folders: [],
        metadata: emptyMetadata(),
        github: github(),
        skipNoteIds: [],
      }),
      applyResult: (result) => {
        notes = result.notes;
      },
      onState: (state) => {
        states.push(state.status);
      },
      isOnline: () => online,
    });
    engine.start();
    await Promise.resolve();
    expect(engine.getState().status).toBe('offline');
    expect(mock.files.get('inbox.md')?.content).toContain('base');
    online = true;
    engine.notifyOnline();
    await vi.runOnlyPendingTimersAsync();
    await Promise.resolve();
    expect(mock.files.get('inbox.md')?.content).toContain('local');
    expect(engine.getState().status).toBe('synced');
    engine.stop();
  });

  it('does not retry authentication failures', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\n') },
      statusFor: () => 401,
    });
    installMockGithub(mock);
    const engine = new AutoSyncEngine({
      getSnapshot: () => ({
        notes: [note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: true, githubSha: null, lastSyncedBody: null, lastSyncedPath: null })],
        folders: [],
        metadata: emptyMetadata(),
        github: github(),
        skipNoteIds: [],
      }),
      applyResult: () => undefined,
      onState: () => undefined,
      isOnline: () => true,
    });
    engine.start();
    await vi.runOnlyPendingTimersAsync();
    const callsAfterFailure = mock.calls.length;
    expect(engine.getState().status).toBe('error');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mock.calls.length).toBe(callsAfterFailure);
    engine.stop();
  });

  it('backs off after a rate-limit response and retries later', async () => {
    let limited = true;
    const mock = createMockGithub({
      files: { 'inbox.md': noteFile('Inbox', '# Inbox\nremoto\n') },
      statusFor: () => (limited ? 429 : null),
      retryAfter: '2',
    });
    installMockGithub(mock);
    const engine = new AutoSyncEngine({
      getSnapshot: () => ({
        notes: [],
        folders: [],
        metadata: emptyMetadata(),
        github: github(),
        skipNoteIds: [],
      }),
      applyResult: () => undefined,
      onState: () => undefined,
      isOnline: () => true,
    });
    engine.start();
    await vi.runOnlyPendingTimersAsync();
    expect(engine.getState().status).toBe('error');
    limited = false;
    await vi.advanceTimersByTimeAsync(2000);
    await Promise.resolve();
    expect(engine.getState().status).toBe('synced');
    engine.stop();
  });
});

describe('retry policy', () => {
  it('uses exponential backoff and refuses to retry auth errors', () => {
    expect(nextBackoffMs(0)).toBe(2000);
    expect(nextBackoffMs(1)).toBe(4000);
    expect(nextBackoffMs(8)).toBe(60_000);
    expect(shouldRetrySyncError(new GithubError('Token inválido o caducado.', 401, 'auth'))).toBe(false);
    expect(shouldRetrySyncError(new GithubError('GitHub pidió esperar antes de volver a sincronizar.', 429, 'rate-limit'))).toBe(true);
  });
});
