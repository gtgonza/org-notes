import type { Folder, Note, SyncConflict } from '../types';
import { emptyFolders, ensureFolderPath, ensureFoldersFromNotes, liveFolders } from './folders';
import { currentNotePath, noteChangedSinceSync, nowIso } from './notes';
import { normalizeFolder, notePath } from './paths';
import { uniqueSlug } from './slug';
import {
  deleteRemotePath,
  getRemoteNote,
  listRemoteTree,
  putGitkeep,
  putRemoteNote,
  type RemoteGitkeep,
  type RemoteNote,
} from './github';

export interface SyncPlan {
  pull: RemoteNote[];
  push: Note[];
  removeLocal: string[];
  removeRemote: Note[];
  conflicts: SyncConflict[];
}

export function bodiesDiffer(a: string, b: string): boolean {
  return normalize(a) !== normalize(b);
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

export function matchLocalNote(localNotes: Note[], remote: Pick<RemoteNote, 'path' | 'slug' | 'folder'>): Note | undefined {
  return (
    localNotes.find((note) => (note.lastSyncedPath ?? '') === remote.path) ||
    localNotes.find((note) => currentNotePath(note) === remote.path) ||
    localNotes.find(
      (note) =>
        note.slug === remote.slug &&
        normalizeFolder(note.folder) === normalizeFolder(remote.folder) &&
        !note.lastSyncedPath,
    ) ||
    localNotes.find(
      (note) =>
        note.slug === remote.slug &&
        !normalizeFolder(note.folder) &&
        !remote.folder &&
        (!note.lastSyncedPath || note.lastSyncedPath === `${note.slug}.md`),
    )
  );
}

export function planSync(localNotes: Note[], remoteNotes: RemoteNote[]): SyncPlan {
  const matchedLocal = new Set<string>();
  const pull: RemoteNote[] = [];
  const push: Note[] = [];
  const removeLocal: string[] = [];
  const removeRemote: Note[] = [];
  const conflicts: SyncConflict[] = [];

  for (const remote of remoteNotes) {
    const local = matchLocalNote(localNotes, remote);
    if (!local) {
      pull.push(remote);
      continue;
    }
    matchedLocal.add(local.id);
    if (local.deleted) {
      const localChanged = noteChangedSinceSync(local) || local.dirty;
      if (localChanged && bodiesDiffer(local.body, remote.body)) {
        conflicts.push(conflictOf(local, remote, false));
      } else {
        removeRemote.push(local);
      }
      continue;
    }

    const localChanged = noteChangedSinceSync(local);
    const remoteChanged = local.githubSha ? local.githubSha !== remote.sha : bodiesDiffer(local.body, remote.body);
    const remoteMoved = currentNotePath(local) !== remote.path && (local.lastSyncedPath ?? currentNotePath(local)) !== remote.path;

    if (!localChanged && (remoteChanged || remoteMoved || normalizeFolder(local.folder) !== normalizeFolder(remote.folder))) {
      pull.push(remote);
    } else if (localChanged && !remoteChanged && !remoteMoved) {
      push.push(local);
    } else if (localChanged && (remoteChanged || remoteMoved)) {
      if (
        bodiesDiffer(local.body, remote.body) ||
        local.title !== remote.title ||
        currentNotePath(local) !== remote.path
      ) {
        conflicts.push(conflictOf(local, remote, false));
      } else {
        pull.push(remote);
      }
    }
  }

  for (const local of localNotes) {
    if (matchedLocal.has(local.id)) continue;
    if (local.deleted) continue;
    if (!local.githubSha) {
      push.push(local);
      continue;
    }
    const localChanged = noteChangedSinceSync(local);
    if (localChanged) {
      conflicts.push({
        noteId: local.id,
        slug: local.slug,
        title: local.title,
        localBody: local.body,
        remoteBody: '',
        remoteSha: null,
        remoteDeleted: true,
        remotePath: null,
        remoteFolder: null,
      });
    } else {
      removeLocal.push(local.id);
    }
  }

  return { pull, push, removeLocal, removeRemote, conflicts };
}

function conflictOf(local: Note, remote: RemoteNote, remoteDeleted: boolean): SyncConflict {
  return {
    noteId: local.id,
    slug: local.slug,
    title: local.title,
    localBody: local.body,
    remoteBody: remote.body,
    remoteSha: remote.sha,
    remoteDeleted,
    remotePath: remote.path,
    remoteFolder: remote.folder,
  };
}

export function applyRemoteNote(local: Note | undefined, remote: RemoteNote, existing: Note[] = []): Note {
  const stamp = remote.updated || nowIso();
  const folder = normalizeFolder(remote.folder);
  const takenIds = existing.filter((note) => note.id !== local?.id).map((note) => note.id);
  const id = local?.id ?? uniqueSlug(remote.slug, takenIds);
  return {
    id,
    slug: remote.slug,
    title: remote.title,
    body: remote.body,
    folder,
    created: remote.created || local?.created || stamp,
    updated: stamp,
    deleted: false,
    dirty: false,
    githubSha: remote.sha,
    lastSyncedBody: remote.body,
    lastSyncedTitle: remote.title,
    lastSyncedUpdated: stamp,
    lastSyncedPath: remote.path,
  };
}

export function markSynced(note: Note, sha: string): Note {
  return {
    ...note,
    dirty: false,
    deleted: false,
    githubSha: sha,
    lastSyncedBody: note.body,
    lastSyncedTitle: note.title,
    lastSyncedUpdated: note.updated,
    lastSyncedPath: currentNotePath(note),
  };
}

export function resolveConflictKeepLocal(note: Note, remoteSha: string | null): Note {
  return {
    ...note,
    deleted: false,
    dirty: true,
    githubSha: remoteSha,
    lastSyncedBody: note.lastSyncedBody,
    lastSyncedTitle: note.lastSyncedTitle,
  };
}

export function resolveConflictKeepRemote(note: Note, conflict: SyncConflict): Note {
  if (conflict.remoteDeleted) {
    return { ...note, deleted: true, dirty: false, githubSha: null };
  }
  return {
    ...note,
    body: conflict.remoteBody,
    title: note.title,
    folder: conflict.remoteFolder != null ? normalizeFolder(conflict.remoteFolder) : note.folder,
    slug: conflict.remotePath ? (conflict.remotePath.split('/').pop() ?? note.slug).replace(/\.md$/i, '') : note.slug,
    deleted: false,
    dirty: false,
    githubSha: conflict.remoteSha,
    lastSyncedBody: conflict.remoteBody,
    lastSyncedTitle: note.title,
    lastSyncedUpdated: nowIso(),
    lastSyncedPath: conflict.remotePath ?? note.lastSyncedPath,
    updated: nowIso(),
  };
}

function mergeRemoteFolders(local: Folder[], remoteFolders: string[], gitkeeps: RemoteGitkeep[]): Folder[] {
  let next = [...local];
  const keepByFolder = new Map(gitkeeps.map((item) => [item.folder, item]));
  for (const path of remoteFolders) {
    next = ensureFolderPath(next, path);
    const index = next.findIndex((folder) => folder.path === path);
    if (index === -1) continue;
    const keep = keepByFolder.get(path);
    next[index] = {
      ...next[index],
      deleted: false,
      dirty: false,
      githubSha: keep?.sha ?? next[index].githubSha,
    };
  }
  return next;
}

export async function runGithubSync(options: {
  notes: Note[];
  folders?: Folder[];
  repo: string;
  branch: string;
  token: string;
}): Promise<{ notes: Note[]; folders: Folder[]; conflicts: SyncConflict[]; pulled: number; pushed: number }> {
  const tree = await listRemoteTree(options.repo, options.branch, options.token);
  const remoteNotes: RemoteNote[] = [];
  for (const file of tree.files) {
    remoteNotes.push(await getRemoteNote(options.repo, options.branch, options.token, file));
  }

  const plan = planSync(options.notes, remoteNotes);
  if (plan.conflicts.length) {
    return {
      notes: options.notes,
      folders: options.folders ?? [],
      conflicts: plan.conflicts,
      pulled: 0,
      pushed: 0,
    };
  }

  const byId = new Map(options.notes.map((n) => [n.id, n]));
  const snapshot = () => [...byId.values()];

  for (const remote of plan.pull) {
    const local = matchLocalNote(snapshot(), remote);
    const next = applyRemoteNote(local, remote, snapshot());
    if (local && local.id !== next.id) byId.delete(local.id);
    byId.set(next.id, next);
  }

  for (const id of plan.removeLocal) {
    const local = byId.get(id);
    if (local) byId.set(id, { ...local, deleted: true, dirty: false });
  }

  let pushed = 0;
  for (const local of plan.removeRemote) {
    const remotePath = local.lastSyncedPath ?? currentNotePath(local);
    if (local.githubSha) {
      await deleteRemotePath(options.repo, options.branch, options.token, remotePath, local.githubSha);
    }
    byId.set(local.id, { ...local, dirty: false, githubSha: null, lastSyncedPath: null });
    pushed += 1;
  }

  const toPush = plan.push.map((n) => byId.get(n.id) ?? n);
  for (const note of toPush) {
    if (note.deleted) continue;
    const path = currentNotePath(note);
    const previousPath = note.lastSyncedPath;
    const shaForPut = previousPath && previousPath !== path ? null : note.githubSha;
    const sha = await putRemoteNote(options.repo, options.branch, options.token, {
      slug: note.slug,
      folder: note.folder,
      path,
      title: note.title,
      body: note.body,
      created: note.created,
      updated: note.updated,
      sha: shaForPut,
    });
    if (previousPath && previousPath !== path && note.githubSha) {
      await deleteRemotePath(options.repo, options.branch, options.token, previousPath, note.githubSha);
    }
    byId.set(note.id, markSynced(note, sha));
    pushed += 1;
  }

  let folders = mergeRemoteFolders(options.folders ?? [], tree.folders, tree.gitkeeps);
  folders = ensureFoldersFromNotes(folders, snapshot());

  const empties = emptyFolders(folders, snapshot());
  const emptyPaths = new Set(empties.map((folder) => folder.path));
  const remoteKeep = new Map(tree.gitkeeps.map((item) => [item.folder, item]));

  for (const folder of liveFolders(folders)) {
    if (!emptyPaths.has(folder.path)) {
      const keep = remoteKeep.get(folder.path);
      if (keep) {
        await deleteRemotePath(options.repo, options.branch, options.token, keep.path, keep.sha);
        pushed += 1;
      }
      const index = folders.findIndex((item) => item.path === folder.path);
      if (index !== -1) folders[index] = { ...folders[index], githubSha: null, dirty: false };
      continue;
    }
    const keep = remoteKeep.get(folder.path);
    if (keep && !folder.dirty) {
      const index = folders.findIndex((item) => item.path === folder.path);
      if (index !== -1) folders[index] = { ...folders[index], githubSha: keep.sha, dirty: false };
      continue;
    }
    const sha = await putGitkeep(options.repo, options.branch, options.token, folder.path, keep?.sha ?? folder.githubSha);
    const index = folders.findIndex((item) => item.path === folder.path);
    if (index !== -1) folders[index] = { ...folders[index], githubSha: sha, dirty: false };
    pushed += 1;
  }

  for (const folder of folders.filter((item) => item.deleted)) {
    const keep = remoteKeep.get(folder.path);
    if (keep) {
      await deleteRemotePath(options.repo, options.branch, options.token, keep.path, keep.sha);
      pushed += 1;
    }
  }

  folders = folders.filter((folder) => !folder.deleted);

  return {
    notes: snapshot(),
    folders,
    conflicts: [],
    pulled: plan.pull.length + plan.removeLocal.length,
    pushed,
  };
}

export function remoteNotePath(note: Pick<Note, 'folder' | 'slug'>): string {
  return notePath(note);
}
