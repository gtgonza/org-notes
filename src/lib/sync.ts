import type { Note, SyncConflict } from '../types';
import { noteChangedSinceSync, nowIso } from './notes';
import {
  deleteRemoteNote,
  getRemoteNote,
  listMarkdownFiles,
  putRemoteNote,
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

export function planSync(localNotes: Note[], remoteNotes: RemoteNote[]): SyncPlan {
  const localBySlug = new Map(localNotes.map((n) => [n.slug, n]));
  const remoteBySlug = new Map(remoteNotes.map((n) => [n.slug, n]));
  const pull: RemoteNote[] = [];
  const push: Note[] = [];
  const removeLocal: string[] = [];
  const removeRemote: Note[] = [];
  const conflicts: SyncConflict[] = [];

  for (const remote of remoteNotes) {
    const local = localBySlug.get(remote.slug);
    if (!local) {
      pull.push(remote);
      continue;
    }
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

    if (!localChanged && remoteChanged) {
      pull.push(remote);
    } else if (localChanged && !remoteChanged) {
      push.push(local);
    } else if (localChanged && remoteChanged) {
      if (bodiesDiffer(local.body, remote.body) || local.title !== remote.title) {
        conflicts.push(conflictOf(local, remote, false));
      } else {
        pull.push(remote);
      }
    }
  }

  for (const local of localNotes) {
    if (remoteBySlug.has(local.slug)) continue;
    if (local.deleted) {
      if (local.githubSha) {
        // already gone remotely
      }
      continue;
    }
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
  };
}

export function applyRemoteNote(local: Note | undefined, remote: RemoteNote): Note {
  const stamp = remote.updated || nowIso();
  return {
    id: local?.id ?? remote.slug,
    slug: remote.slug,
    title: remote.title,
    body: remote.body,
    created: remote.created || local?.created || stamp,
    updated: stamp,
    deleted: false,
    dirty: false,
    githubSha: remote.sha,
    lastSyncedBody: remote.body,
    lastSyncedTitle: remote.title,
    lastSyncedUpdated: stamp,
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
    deleted: false,
    dirty: false,
    githubSha: conflict.remoteSha,
    lastSyncedBody: conflict.remoteBody,
    lastSyncedTitle: note.title,
    lastSyncedUpdated: nowIso(),
    updated: nowIso(),
  };
}

export async function runGithubSync(options: {
  notes: Note[];
  repo: string;
  branch: string;
  token: string;
}): Promise<{ notes: Note[]; conflicts: SyncConflict[]; pulled: number; pushed: number }> {
  const files = await listMarkdownFiles(options.repo, options.branch, options.token);
  const remoteNotes: RemoteNote[] = [];
  for (const file of files) {
    remoteNotes.push(await getRemoteNote(options.repo, options.branch, options.token, file));
  }

  const plan = planSync(options.notes, remoteNotes);
  if (plan.conflicts.length) {
    return { notes: options.notes, conflicts: plan.conflicts, pulled: 0, pushed: 0 };
  }

  const byId = new Map(options.notes.map((n) => [n.id, n]));
  const bySlug = new Map(options.notes.map((n) => [n.slug, n]));

  for (const remote of plan.pull) {
    const local = bySlug.get(remote.slug);
    const next = applyRemoteNote(local, remote);
    byId.set(next.id, next);
    bySlug.set(next.slug, next);
  }

  for (const id of plan.removeLocal) {
    const local = byId.get(id);
    if (local) byId.set(id, { ...local, deleted: true, dirty: false });
  }

  let pushed = 0;
  for (const local of plan.removeRemote) {
    if (local.githubSha) {
      await deleteRemoteNote(options.repo, options.branch, options.token, local.slug, local.githubSha);
    }
    byId.set(local.id, { ...local, dirty: false, githubSha: null });
    pushed += 1;
  }

  const toPush = plan.push.map((n) => byId.get(n.id) ?? n);
  for (const note of toPush) {
    if (note.deleted) continue;
    const sha = await putRemoteNote(options.repo, options.branch, options.token, {
      slug: note.slug,
      title: note.title,
      body: note.body,
      created: note.created,
      updated: note.updated,
      sha: note.githubSha,
    });
    byId.set(note.id, markSynced(note, sha));
    pushed += 1;
  }

  return {
    notes: [...byId.values()],
    conflicts: [],
    pulled: plan.pull.length + plan.removeLocal.length,
    pushed,
  };
}
