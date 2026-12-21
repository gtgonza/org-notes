import { describe, expect, it } from 'vitest';
import type { Folder, Note, OrgNotesMetadata } from '../types';
import {
  mergeNote,
  mergeWorkspaceState,
  noteToCloud,
  type CloudNote,
} from './firestoreMerge';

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

function folder(path: string, partial: Partial<Folder> = {}): Folder {
  return {
    path,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    dirty: false,
    githubSha: null,
    ...partial,
  };
}

function metadata(partial: Partial<OrgNotesMetadata> = {}): OrgNotesMetadata {
  return {
    version: 1,
    updated: '2026-01-01T00:00:00.000Z',
    sectionColors: {},
    pinnedNotes: [],
    pinnedFolders: [],
    emptyFolders: [],
    ...partial,
  };
}

function cloud(partial: Partial<CloudNote> & Pick<CloudNote, 'id'>): CloudNote {
  return {
    slug: partial.slug ?? partial.id,
    title: partial.title ?? partial.id,
    body: partial.body ?? `# ${partial.id}\n`,
    folder: '',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    deleted: false,
    ...partial,
  };
}

describe('firestore merge and migration', () => {
  it('uploads local-only notes and folders on first sync', () => {
    const localNotes = [
      note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n', dirty: true }),
      note({ id: 'guia', title: 'Guía', body: '# Guía\n', folder: 'Estudio', dirty: true }),
    ];
    const result = mergeWorkspaceState(
      localNotes,
      [],
      [folder('Estudio')],
      [],
      metadata({ pinnedNotes: ['inbox'], emptyFolders: ['Estudio'] }),
      null,
      {},
      { firstSync: true },
    );
    expect(result.noteUploads.map((item) => item.id).sort()).toEqual(['guia', 'inbox']);
    expect(result.folderUploads.map((item) => item.path)).toEqual(['Estudio']);
    expect(result.uploadMetadata).toBe(true);
    expect(result.notes).toHaveLength(2);
  });

  it('lets the newer updated timestamp win', () => {
    const local = note({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\nlocal\n',
      updated: '2026-01-02T00:00:00.000Z',
    });
    const remote = cloud({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\nremoto\n',
      updated: '2026-01-03T00:00:00.000Z',
    });
    expect(mergeNote(local, remote).note?.body).toContain('remoto');

    const newerLocal = mergeNote(
      { ...local, updated: '2026-01-04T00:00:00.000Z' },
      remote,
    );
    expect(newerLocal.note?.body).toContain('local');
    expect(newerLocal.upload).toBe(true);
  });

  it('propagates deletions and does not resurrect a newer tombstone', () => {
    const live = note({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\n',
      updated: '2026-01-02T00:00:00.000Z',
    });
    const deletedRemote = cloud({
      id: 'inbox',
      deleted: true,
      updated: '2026-01-03T00:00:00.000Z',
    });
    const applied = mergeNote(live, deletedRemote);
    expect(applied.note?.deleted).toBe(true);

    const staleLiveRemote = cloud({
      id: 'inbox',
      body: '# Inbox\nviejo\n',
      deleted: false,
      updated: '2026-01-01T00:00:00.000Z',
    });
    const kept = mergeNote(applied.note ?? live, staleLiveRemote);
    expect(kept.note?.deleted).toBe(true);
    expect(kept.upload).toBe(true);
  });

  it('does not clobber the note being typed even if remote is newer', () => {
    const local = note({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\nestoy escribiendo\n',
      updated: '2026-01-02T00:00:00.000Z',
      dirty: true,
    });
    const remote = cloud({
      id: 'inbox',
      body: '# Inbox\notro dispositivo\n',
      updated: '2026-01-05T00:00:00.000Z',
    });
    const merged = mergeNote(local, remote, { activeNoteId: 'inbox' });
    expect(merged.note?.body).toContain('estoy escribiendo');
    expect(merged.note?.dirty).toBe(true);
  });

  it('keeps a local tombstone when a pending delete is still in the undo window', () => {
    const deleted = note({
      id: 'inbox',
      title: 'Inbox',
      body: '# Inbox\n',
      deleted: true,
      dirty: true,
      updated: '2026-01-04T00:00:00.000Z',
    });
    const remote = noteToCloud(note({ id: 'inbox', title: 'Inbox', body: '# Inbox\n' }));
    const merged = mergeNote(deleted, remote, { pendingNoteIds: ['inbox'] });
    expect(merged.note?.deleted).toBe(true);
  });
});
