import type { Folder, Note, OrgNotesMetadata, SyncConflict } from '../types';
import {
  deletedFolderPaths,
  emptyFolders,
  ensureFolderPath,
  ensureFoldersFromNotes,
  isDeletedFolderPath,
  liveFolders,
} from './folders';
import {
  commitTreeChanges,
  getBranchHead,
  getRemoteMetadata,
  getRemoteNote,
  isConflictError,
  listRemoteTree,
  serializeNoteContent,
  type RemoteGitkeep,
  type RemoteNote,
  type TreeChange,
} from './github';
import { currentNotePath, noteChangedSinceSync, nowIso } from './notes';
import {
  emptyMetadata,
  mergeMetadata,
  metadataEquals,
  metadataFromState,
  parseMetadata,
  serializeMetadata,
  stripDeletedFolders,
  ORG_NOTES_META_PATH,
} from './orgNotesMeta';
import { gitkeepPath, normalizeFolder, notePath } from './paths';
import { uniqueSlug } from './slug';

const SYNC_CONFLICT_RETRIES = 2;

export interface SyncPlan {
  pull: RemoteNote[];
  push: Note[];
  removeLocal: string[];
  removeRemote: Note[];
  conflicts: SyncConflict[];
}

export interface SyncRunResult {
  notes: Note[];
  folders: Folder[];
  metadata: OrgNotesMetadata;
  metadataSha: string | null;
  commitSha: string | null;
  conflicts: SyncConflict[];
  pulled: number;
  pushed: number;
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
  const tombstones = deletedFolderPaths(local);
  const keepByFolder = new Map(gitkeeps.map((item) => [item.folder, item]));
  for (const path of remoteFolders) {
    if (isDeletedFolderPath(path, tombstones)) continue;
    next = ensureFolderPath(next, path, { reviveDeleted: false });
    const index = next.findIndex((folder) => folder.path === path);
    if (index === -1) continue;
    if (next[index].deleted) continue;
    const keep = keepByFolder.get(path);
    next[index] = {
      ...next[index],
      dirty: false,
      githubSha: keep?.sha ?? next[index].githubSha,
    };
  }
  return next;
}

function remoteHasDeletedFolder(path: string, treeFolders: string[], gitkeeps: RemoteGitkeep[], metadata: OrgNotesMetadata | null): boolean {
  if (treeFolders.some((folder) => folder === path || folder.startsWith(`${path}/`))) return true;
  if (gitkeeps.some((item) => item.folder === path || item.folder.startsWith(`${path}/`))) return true;
  return Boolean(metadata?.emptyFolders.some((folder) => folder === path || folder.startsWith(`${path}/`)));
}

async function loadRemoteNotes(
  repo: string,
  branch: string,
  token: string,
  files: Array<{ path: string; sha: string; slug: string; folder: string }>,
  localNotes: Note[],
): Promise<RemoteNote[]> {
  const remoteNotes: RemoteNote[] = [];
  for (const file of files) {
    const local = matchLocalNote(localNotes, file);
    if (local?.githubSha && local.githubSha === file.sha && local.lastSyncedBody != null) {
      remoteNotes.push({
        slug: file.slug,
        folder: file.folder,
        path: file.path,
        sha: file.sha,
        title: local.lastSyncedTitle ?? local.title,
        body: local.lastSyncedBody,
        updated: local.lastSyncedUpdated,
        created: local.created,
      });
      continue;
    }
    remoteNotes.push(await getRemoteNote(repo, branch, token, file));
  }
  return remoteNotes;
}

export function hasPendingLocalChanges(
  notes: Note[],
  folders: Folder[],
  metadataDirty: boolean,
  skipNoteIds: Iterable<string> = [],
): boolean {
  const skip = new Set(skipNoteIds);
  if (metadataDirty) return true;
  if (folders.some((folder) => folder.dirty)) return true;
  return notes.some((note) => {
    if (skip.has(note.id)) return false;
    if (note.deleted) return Boolean(note.githubSha || note.lastSyncedPath);
    return note.dirty || noteChangedSinceSync(note);
  });
}

export function reconcileAfterSync(snapshot: Note[], current: Note[], synced: Note[]): Note[] {
  const snapById = new Map(snapshot.map((note) => [note.id, note]));
  const syncedById = new Map(synced.map((note) => [note.id, note]));
  const currentById = new Map(current.map((note) => [note.id, note]));
  const ids = new Set([...currentById.keys(), ...syncedById.keys()]);
  const next: Note[] = [];

  for (const id of ids) {
    const live = currentById.get(id);
    const applied = syncedById.get(id);
    const before = snapById.get(id);
    if (!live && applied) {
      next.push(applied);
      continue;
    }
    if (live && !applied) {
      next.push(live);
      continue;
    }
    if (!live || !applied) continue;
    const editedDuringSync =
      !before ||
      live.body !== before.body ||
      live.title !== before.title ||
      live.folder !== before.folder ||
      live.slug !== before.slug ||
      live.deleted !== before.deleted ||
      live.updated !== before.updated;
    if (!editedDuringSync) {
      next.push(applied);
      continue;
    }
    next.push({
      ...live,
      githubSha: applied.githubSha ?? live.githubSha,
      lastSyncedBody: applied.lastSyncedBody,
      lastSyncedTitle: applied.lastSyncedTitle,
      lastSyncedUpdated: applied.lastSyncedUpdated,
      lastSyncedPath: applied.lastSyncedPath,
      dirty: true,
    });
  }

  return next;
}

export async function runGithubSync(options: {
  notes: Note[];
  folders?: Folder[];
  metadata?: OrgNotesMetadata;
  lastSyncedMetadata?: OrgNotesMetadata | null;
  lastCommitSha?: string | null;
  lastMetadataSha?: string | null;
  metadataDirty?: boolean;
  skipNoteIds?: string[];
  repo: string;
  branch: string;
  token: string;
}): Promise<SyncRunResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= SYNC_CONFLICT_RETRIES; attempt += 1) {
    try {
      return await runGithubSyncOnce(options);
    } catch (error) {
      lastError = error;
      if (!isConflictError(error) || attempt === SYNC_CONFLICT_RETRIES) throw error;
    }
  }
  throw lastError;
}

async function runGithubSyncOnce(options: {
  notes: Note[];
  folders?: Folder[];
  metadata?: OrgNotesMetadata;
  lastSyncedMetadata?: OrgNotesMetadata | null;
  lastCommitSha?: string | null;
  lastMetadataSha?: string | null;
  metadataDirty?: boolean;
  skipNoteIds?: string[];
  repo: string;
  branch: string;
  token: string;
}): Promise<SyncRunResult> {
  const skip = new Set(options.skipNoteIds ?? []);
  const workingNotes = options.notes.filter((note) => !skip.has(note.id) || Boolean(note.githubSha));
  const skipped = options.notes.filter((note) => skip.has(note.id) && !note.githubSha);

  const head = await getBranchHead(options.repo, options.branch, options.token);
  const tree = await listRemoteTree(options.repo, options.branch, options.token);
  const remoteNotes = await loadRemoteNotes(options.repo, options.branch, options.token, tree.files, workingNotes);
  const plan = planSync(workingNotes, remoteNotes);
  const conflictIds = new Set(plan.conflicts.map((conflict) => conflict.noteId));

  const byId = new Map(workingNotes.map((note) => [note.id, note]));
  const snapshot = () => [...byId.values()];

  const tombstones = deletedFolderPaths(options.folders ?? []);

  for (const remote of plan.pull) {
    const local = matchLocalNote(snapshot(), remote);
    if (local && conflictIds.has(local.id)) continue;
    const next = applyRemoteNote(local, remote, snapshot());
    if (isDeletedFolderPath(next.folder, tombstones)) {
      next.folder = '';
      next.dirty = true;
    }
    if (local && local.id !== next.id) byId.delete(local.id);
    byId.set(next.id, next);
  }

  for (const id of plan.removeLocal) {
    if (conflictIds.has(id)) continue;
    const local = byId.get(id);
    if (local) byId.set(id, { ...local, deleted: true, dirty: false });
  }

  const localMetadata =
    options.metadata ??
    metadataFromState(
      { sectionColors: {}, pinnedNotes: [], pinnedFolders: [] },
      options.folders ?? [],
      snapshot(),
    );
  let remoteMetadata: OrgNotesMetadata | null = null;
  if (tree.metadataSha) {
    const remoteFile = await getRemoteMetadata(options.repo, options.token, tree.metadataSha);
    remoteMetadata = remoteFile ? parseMetadata(remoteFile.raw) : null;
  }
  const mergedMetadata = stripDeletedFolders(
    mergeMetadata(options.lastSyncedMetadata ?? null, localMetadata, remoteMetadata, {
      localDirty: Boolean(options.metadataDirty),
      lastSynced: Boolean(options.lastSyncedMetadata || options.lastMetadataSha),
    }),
    tombstones,
  );

  let folders = mergeRemoteFolders(options.folders ?? [], tree.folders, tree.gitkeeps);
  for (const path of mergedMetadata.emptyFolders) {
    if (isDeletedFolderPath(path, tombstones)) continue;
    folders = ensureFolderPath(folders, path, { reviveDeleted: false });
  }
  folders = ensureFoldersFromNotes(
    folders.filter((folder) => !folder.deleted || tombstones.has(folder.path)),
    snapshot().filter((note) => !isDeletedFolderPath(note.folder, tombstones)),
  );
  for (const folder of options.folders ?? []) {
    if (!folder.deleted) continue;
    if (folders.some((item) => item.path === folder.path)) {
      const index = folders.findIndex((item) => item.path === folder.path);
      folders[index] = { ...folder, deleted: true, dirty: true };
      continue;
    }
    folders.push({ ...folder, deleted: true, dirty: true });
  }

  const changes: TreeChange[] = [];
  const pushedNotes: Note[] = [];

  for (const local of plan.removeRemote) {
    if (conflictIds.has(local.id)) continue;
    const remotePath = local.lastSyncedPath ?? currentNotePath(local);
    changes.push({ path: remotePath, content: null });
    byId.set(local.id, { ...local, dirty: false, githubSha: null, lastSyncedPath: null });
    pushedNotes.push(local);
  }

  const toPush = plan.push.map((note) => byId.get(note.id) ?? note).filter((note) => !conflictIds.has(note.id));
  for (const note of toPush) {
    if (note.deleted) continue;
    const path = currentNotePath(note);
    const previousPath = note.lastSyncedPath;
    changes.push({
      path,
      content: serializeNoteContent(note),
    });
    if (previousPath && previousPath !== path) {
      changes.push({ path: previousPath, content: null });
    }
    pushedNotes.push(note);
  }

  const empties = emptyFolders(folders, snapshot());
  const emptyPaths = new Set(empties.map((folder) => folder.path));
  const remoteKeep = new Map(tree.gitkeeps.map((item) => [item.folder, item]));

  for (const folder of liveFolders(folders)) {
    if (!emptyPaths.has(folder.path)) {
      const keep = remoteKeep.get(folder.path);
      if (keep) changes.push({ path: keep.path, content: null });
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
    if (!keep || folder.dirty) {
      changes.push({ path: gitkeepPath(folder.path), content: '\n' });
    }
    const index = folders.findIndex((item) => item.path === folder.path);
    if (index !== -1) folders[index] = { ...folders[index], githubSha: keep?.sha ?? folder.githubSha, dirty: false };
  }

  for (const folder of folders.filter((item) => item.deleted)) {
    const keep = remoteKeep.get(folder.path);
    if (keep) changes.push({ path: keep.path, content: null });
    for (const file of tree.files) {
      if (file.folder === folder.path || file.folder.startsWith(`${folder.path}/`)) {
        const local = matchLocalNote(snapshot(), file);
        if (local && !local.deleted && currentNotePath(local) !== file.path) {
          changes.push({ path: file.path, content: null });
        }
      }
    }
  }

  const metadataPayload = stripDeletedFolders(
    {
      ...mergedMetadata,
      emptyFolders: empties.map((folder) => folder.path),
      updated: nowIso(),
    },
    tombstones,
  );
  const shouldWriteMetadata =
    Boolean(options.metadataDirty) ||
    !tree.metadataSha ||
    !remoteMetadata ||
    !metadataEquals(metadataPayload, remoteMetadata);
  if (shouldWriteMetadata && (metadataHasUsefulContent(metadataPayload) || Boolean(tree.metadataSha) || Boolean(options.metadataDirty))) {
    changes.push({ path: ORG_NOTES_META_PATH, content: serializeMetadata(metadataPayload) });
  }

  let commitSha = head?.commitSha ?? options.lastCommitSha ?? null;
  let metadataSha = tree.metadataSha;
  const uniqueChanges = uniqueTreeChanges(changes);
  let committedFolderDeletes = false;

  if (uniqueChanges.length && plan.conflicts.length === 0) {
    const committed = await commitTreeChanges({
      repo: options.repo,
      branch: options.branch,
      token: options.token,
      changes: uniqueChanges,
      message: commitMessage(uniqueChanges),
      expectedHeadSha: head?.commitSha ?? null,
    });
    commitSha = committed.commitSha || commitSha;
    committedFolderDeletes = true;
    for (const note of pushedNotes) {
      const current = byId.get(note.id);
      if (!current || current.deleted) continue;
      const sha = committed.blobShas[currentNotePath(current)];
      if (sha) byId.set(current.id, markSynced(current, sha));
    }
    for (const folder of liveFolders(folders)) {
      const sha = committed.blobShas[gitkeepPath(folder.path)];
      if (!sha) continue;
      const index = folders.findIndex((item) => item.path === folder.path);
      if (index !== -1) folders[index] = { ...folders[index], githubSha: sha, dirty: false };
    }
    if (committed.blobShas[ORG_NOTES_META_PATH]) metadataSha = committed.blobShas[ORG_NOTES_META_PATH];
  } else if (uniqueChanges.length && plan.conflicts.length > 0) {
    const safeChanges = uniqueChanges.filter((change) => !changeTouchesConflict(change, plan.conflicts, workingNotes));
    if (safeChanges.length) {
      const committed = await commitTreeChanges({
        repo: options.repo,
        branch: options.branch,
        token: options.token,
        changes: safeChanges,
        message: commitMessage(safeChanges),
        expectedHeadSha: head?.commitSha ?? null,
      });
      commitSha = committed.commitSha || commitSha;
      committedFolderDeletes = true;
      for (const note of pushedNotes) {
        if (conflictIds.has(note.id)) continue;
        const current = byId.get(note.id);
        if (!current || current.deleted) continue;
        const sha = committed.blobShas[currentNotePath(current)];
        if (sha) byId.set(current.id, markSynced(current, sha));
      }
      if (committed.blobShas[ORG_NOTES_META_PATH]) metadataSha = committed.blobShas[ORG_NOTES_META_PATH];
    }
  } else if (!uniqueChanges.length) {
    committedFolderDeletes = true;
  }

  folders = folders.filter((folder) => {
    if (!folder.deleted) return true;
    const remoteStillHas = remoteHasDeletedFolder(folder.path, tree.folders, tree.gitkeeps, remoteMetadata);
    if (committedFolderDeletes && (!remoteStillHas || uniqueChanges.length > 0)) return false;
    return true;
  });

  const notes = [...snapshot(), ...skipped];
  return {
    notes,
    folders,
    metadata: metadataPayload,
    metadataSha,
    commitSha,
    conflicts: plan.conflicts,
    pulled: plan.pull.filter((remote) => {
      const local = matchLocalNote(workingNotes, remote);
      return !local || !conflictIds.has(local.id);
    }).length + plan.removeLocal.filter((id) => !conflictIds.has(id)).length,
    pushed: uniqueChanges.length,
  };
}

function metadataHasUsefulContent(metadata: OrgNotesMetadata): boolean {
  return (
    Object.keys(metadata.sectionColors).length > 0 ||
    metadata.pinnedNotes.length > 0 ||
    metadata.pinnedFolders.length > 0 ||
    metadata.emptyFolders.length > 0
  );
}

function uniqueTreeChanges(changes: TreeChange[]): TreeChange[] {
  const byPath = new Map<string, TreeChange>();
  for (const change of changes) byPath.set(change.path, change);
  return [...byPath.values()];
}

function changeTouchesConflict(change: TreeChange, conflicts: SyncConflict[], notes: Note[]): boolean {
  for (const conflict of conflicts) {
    const note = notes.find((item) => item.id === conflict.noteId);
    const paths = new Set(
      [conflict.remotePath, note ? currentNotePath(note) : null, note?.lastSyncedPath ?? null].filter(
        (path): path is string => Boolean(path),
      ),
    );
    if (paths.has(change.path)) return true;
  }
  return false;
}

function commitMessage(changes: TreeChange[]): string {
  const writes = changes.filter((change) => change.content != null).length;
  const deletes = changes.filter((change) => change.content == null).length;
  if (writes && deletes) return `Sincronizar notas (${writes} cambios, ${deletes} eliminados)`;
  if (deletes) return `Sincronizar notas (${deletes} eliminados)`;
  if (writes === 1) return `Sincronizar ${changes[0]?.path ?? 'notas'}`;
  return `Sincronizar notas (${writes} archivos)`;
}

export function remoteNotePath(note: Pick<Note, 'folder' | 'slug'>): string {
  return notePath(note);
}

export function defaultSyncMetadata(): OrgNotesMetadata {
  return emptyMetadata();
}
