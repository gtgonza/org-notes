import type { Folder, Note, OrgNotesMetadata } from '../types';
import { emptyMetadata } from './orgNotesMeta';
import { normalizeFolder } from './paths';

export interface CloudNote {
  ink?: string;
  blockIds?: string;
  id: string;
  slug: string;
  title: string;
  body: string;
  folder: string;
  created: string;
  updated: string;
  deleted: boolean;
}

export interface CloudFolder {
  path: string;
  deleted: boolean;
  updated: string;
}

export interface CloudWorkspace {
  sectionColors: Record<string, string>;
  pinnedNotes: string[];
  pinnedFolders: string[];
  emptyFolders: string[];
  updated: string;
}

export interface MergeContext {
  activeNoteId?: string | null;
  pendingNoteIds?: Iterable<string>;
  pendingFolderPaths?: Iterable<string>;
  dirtyNoteIds?: Iterable<string>;
  dirtyFolderPaths?: Iterable<string>;
  skipNoteIds?: Iterable<string>;
}

export interface NoteMergeResult {
  note: Note | null;
  upload: boolean;
}

export interface FolderMergeResult {
  folder: Folder | null;
  upload: boolean;
}

export interface WorkspaceMergeResult {
  notes: Note[];
  folders: Folder[];
  metadata: OrgNotesMetadata;
  noteUploads: CloudNote[];
  folderUploads: CloudFolder[];
  uploadMetadata: boolean;
}

export function folderDocId(path: string): string {
  return encodeURIComponent(normalizeFolder(path));
}

export function folderPathFromDoc(id: string, path?: string): string {
  if (path && normalizeFolder(path)) return normalizeFolder(path);
  try {
    return normalizeFolder(decodeURIComponent(id));
  } catch {
    return normalizeFolder(id);
  }
}

export function noteToCloud(note: Note): CloudNote {
  // Leave room for Firestore metadata. Only encode large multilingual bodies.
  const available=900000-(note.ink?.length ?? 0)-(note.blockIds?.length ?? 0);
  const includeIds=note.blockIds && (note.body.length*3 < available ||
    (note.body.length < available && new TextEncoder().encode(note.body).length < available));
  return {
    ...(note.ink ? {ink:note.ink} : {}),
    ...(includeIds ? {blockIds:note.blockIds} : {}),
    id: note.id,
    slug: note.slug,
    title: note.title,
    body: note.body,
    folder: normalizeFolder(note.folder),
    created: note.created,
    updated: note.updated,
    deleted: Boolean(note.deleted),
  };
}

export function folderToCloud(folder: Folder): CloudFolder {
  return {
    path: normalizeFolder(folder.path),
    deleted: Boolean(folder.deleted),
    updated: folder.updated,
  };
}

export function workspaceToCloud(metadata: OrgNotesMetadata): CloudWorkspace {
  return {
    sectionColors: { ...metadata.sectionColors },
    pinnedNotes: [...metadata.pinnedNotes],
    pinnedFolders: [...metadata.pinnedFolders],
    emptyFolders: [...metadata.emptyFolders],
    updated: metadata.updated,
  };
}

export function cloudToNote(cloud: CloudNote, local?: Note): Note {
  return {
    ...(cloud.ink ? {ink:cloud.ink} : {}),
    ...(cloud.blockIds ? {blockIds:cloud.blockIds} : local?.body===cloud.body && local.blockIds ? {blockIds:local.blockIds} : {}),
    id: cloud.id,
    slug: cloud.slug || local?.slug || cloud.id,
    title: cloud.title,
    body: cloud.body,
    folder: normalizeFolder(cloud.folder),
    created: cloud.created || local?.created || cloud.updated,
    updated: cloud.updated,
    deleted: Boolean(cloud.deleted),
    dirty: false,
    githubSha: local?.githubSha ?? null,
    lastSyncedBody: cloud.body,
    lastSyncedTitle: cloud.title,
    lastSyncedUpdated: cloud.updated,
    lastSyncedPath: local?.lastSyncedPath ?? null,
  };
}

export function cloudToFolder(cloud: CloudFolder, local?: Folder): Folder {
  return {
    path: normalizeFolder(cloud.path),
    created: local?.created || cloud.updated,
    updated: cloud.updated,
    deleted: Boolean(cloud.deleted),
    dirty: false,
    githubSha: local?.githubSha ?? null,
  };
}

export function parseCloudNote(id: string, data: Record<string, unknown> | undefined): CloudNote | null {
  if (!data) return null;
  const noteId = typeof data.id === 'string' && data.id.trim() ? data.id : id;
  if (!noteId) return null;
  return {
    ...(typeof data.ink==='string' && data.ink ? {ink:data.ink} : {}),
    ...(typeof data.blockIds==='string' ? {blockIds:data.blockIds} : {}),
    id: noteId,
    slug: typeof data.slug === 'string' ? data.slug : noteId,
    title: typeof data.title === 'string' ? data.title : '',
    body: typeof data.body === 'string' ? data.body : '',
    folder: typeof data.folder === 'string' ? normalizeFolder(data.folder) : '',
    created: typeof data.created === 'string' ? data.created : '',
    updated: typeof data.updated === 'string' ? data.updated : '',
    deleted: Boolean(data.deleted),
  };
}

export function parseCloudFolder(id: string, data: Record<string, unknown> | undefined): CloudFolder | null {
  if (!data && !id) return null;
  const path = folderPathFromDoc(id, typeof data?.path === 'string' ? data.path : undefined);
  if (!path) return null;
  return {
    path,
    deleted: Boolean(data?.deleted),
    updated: typeof data?.updated === 'string' ? data.updated : '',
  };
}

export function parseCloudWorkspace(data: Record<string, unknown> | undefined): CloudWorkspace | null {
  if (!data) return null;
  return {
    sectionColors: asStringRecord(data.sectionColors),
    pinnedNotes: asStringList(data.pinnedNotes),
    pinnedFolders: asStringList(data.pinnedFolders).map(normalizeFolder).filter(Boolean),
    emptyFolders: asStringList(data.emptyFolders).map(normalizeFolder).filter(Boolean),
    updated: typeof data.updated === 'string' ? data.updated : '',
  };
}

export function notesEqual(a: Pick<Note, 'slug' | 'title' | 'body' | 'ink' | 'blockIds' | 'folder' | 'deleted'>, b: CloudNote): boolean {
  return (
    a.slug === b.slug &&
    a.title === b.title &&
    a.body === b.body && a.ink === b.ink &&
    (a.blockIds===b.blockIds || (!a.ink && !a.blockIds?.includes(':') && !b.blockIds?.includes(':'))) &&
    normalizeFolder(a.folder) === normalizeFolder(b.folder) &&
    Boolean(a.deleted) === Boolean(b.deleted)
  );
}

export function mergeNote(local: Note | undefined, remote: CloudNote | undefined, ctx: MergeContext = {}): NoteMergeResult {
  if (!local && !remote) return { note: null, upload: false };
  if (!local && remote) return { note: cloudToNote(remote), upload: false };
  if (local && !remote) {
    if (shouldSkipNote(local.id, ctx)) return { note: local, upload: false };
    return { note: local, upload: true };
  }
  if (!local || !remote) return { note: local ?? null, upload: false };

  if (shouldProtectLocalNote(local, ctx)) {
    return { note: local, upload: !shouldSkipNote(local.id, ctx) && !notesEqual(local, remote) };
  }

  const remoteWins = remote.updated > local.updated || (remote.updated === local.updated && remoteWinsTie(local, remote));
  if (remoteWins) {
    return { note: cloudToNote(remote, local), upload: false };
  }

  const upload = !shouldSkipNote(local.id, ctx) && (!notesEqual(local, remote) || local.updated > remote.updated);
  return { note: { ...local, dirty: upload ? local.dirty : false }, upload };
}

export function mergeFolder(
  local: Folder | undefined,
  remote: CloudFolder | undefined,
  ctx: MergeContext = {},
): FolderMergeResult {
  if (!local && !remote) return { folder: null, upload: false };
  if (!local && remote) return { folder: cloudToFolder(remote), upload: false };
  if (local && !remote) return { folder: local, upload: true };
  if (!local || !remote) return { folder: local ?? null, upload: false };

  if (shouldProtectLocalFolder(local, ctx)) {
    return { folder: local, upload: local.deleted !== remote.deleted || local.updated > remote.updated };
  }

  const remoteWins =
    remote.updated > local.updated ||
    (remote.updated === local.updated && remote.deleted && !local.deleted);
  if (remoteWins) return { folder: cloudToFolder(remote, local), upload: false };

  const upload = local.deleted !== remote.deleted || local.updated > remote.updated;
  return { folder: { ...local, dirty: upload ? local.dirty : false }, upload };
}

export function mergeWorkspace(
  local: OrgNotesMetadata,
  remote: CloudWorkspace | null,
  options: { firstSync?: boolean } = {},
): { metadata: OrgNotesMetadata; upload: boolean } {
  if (!remote) {
    return { metadata: local, upload: metadataHasContent(local) };
  }
  const remoteMeta = cloudWorkspaceToMetadata(remote);
  if (options.firstSync) {
    const merged = unionMetadata(local, remoteMeta);
    const upload = !metadataContentEquals(merged, remoteMeta);
    return { metadata: { ...merged, updated: newerStamp(local.updated, remote.updated) }, upload };
  }
  if (remote.updated > local.updated) return { metadata: remoteMeta, upload: false };
  if (local.updated > remote.updated) {
    return { metadata: local, upload: !metadataContentEquals(local, remoteMeta) };
  }
  return { metadata: remoteMeta, upload: false };
}

export function mergeWorkspaceState(
  localNotes: Note[],
  remoteNotes: CloudNote[],
  localFolders: Folder[],
  remoteFolders: CloudFolder[],
  localMetadata: OrgNotesMetadata,
  remoteMetadata: CloudWorkspace | null,
  ctx: MergeContext = {},
  options: { firstSync?: boolean } = {},
): WorkspaceMergeResult {
  // Materialize each iterable once. This also supports single-use iterators.
  ctx = {
    ...ctx,
    skipNoteIds: new Set(ctx.skipNoteIds),
    dirtyNoteIds: new Set(ctx.dirtyNoteIds),
    pendingNoteIds: new Set(ctx.pendingNoteIds),
    dirtyFolderPaths: normalizedPaths(ctx.dirtyFolderPaths),
    pendingFolderPaths: normalizedPaths(ctx.pendingFolderPaths),
  };
  const remoteNoteMap = new Map(remoteNotes.map((note) => [note.id, note]));
  const localNoteMap = new Map(localNotes.map((note) => [note.id, note]));
  const noteIds = new Set([...localNoteMap.keys(), ...remoteNoteMap.keys()]);
  const notes: Note[] = [];
  const noteUploads: CloudNote[] = [];

  for (const id of noteIds) {
    const merged = mergeNote(localNoteMap.get(id), remoteNoteMap.get(id), ctx);
    if (!merged.note) continue;
    notes.push(merged.note);
    if (merged.upload) noteUploads.push(noteToCloud(merged.note));
  }

  const remoteFolderMap = new Map(remoteFolders.map((folder) => [normalizeFolder(folder.path), folder]));
  const localFolderMap = new Map(localFolders.map((folder) => [normalizeFolder(folder.path), folder]));
  const folderPaths = new Set([...localFolderMap.keys(), ...remoteFolderMap.keys()].filter(Boolean));
  const folders: Folder[] = [];
  const folderUploads: CloudFolder[] = [];

  for (const path of folderPaths) {
    const merged = mergeFolder(localFolderMap.get(path), remoteFolderMap.get(path), ctx);
    if (!merged.folder) continue;
    folders.push(merged.folder);
    if (merged.upload) folderUploads.push(folderToCloud(merged.folder));
  }

  const workspace = mergeWorkspace(localMetadata, remoteMetadata, options);
  return {
    notes,
    folders,
    metadata: workspace.metadata,
    noteUploads,
    folderUploads,
    uploadMetadata: workspace.upload,
  };
}

export function cloudWorkspaceToMetadata(workspace: CloudWorkspace): OrgNotesMetadata {
  return {
    version: 1,
    updated: workspace.updated || emptyMetadata().updated,
    sectionColors: { ...workspace.sectionColors },
    pinnedNotes: [...workspace.pinnedNotes],
    pinnedFolders: [...workspace.pinnedFolders],
    emptyFolders: [...workspace.emptyFolders],
  };
}

function shouldSkipNote(id: string, ctx: MergeContext): boolean {
  return contains(ctx.skipNoteIds,id);
}

function contains(values: Iterable<string> | undefined, key: string) {
  return values instanceof Set ? values.has(key) : new Set(values).has(key);
}

class FolderPaths extends Set<string> {}
function normalizedPaths(values?: Iterable<string>) {
  return values instanceof FolderPaths ? values : new FolderPaths(Array.from(values ?? [],normalizeFolder));
}

function shouldProtectLocalNote(local: Note, ctx: MergeContext): boolean {
  return contains(ctx.pendingNoteIds,local.id) || contains(ctx.dirtyNoteIds,local.id);
}

function shouldProtectLocalFolder(local: Folder, ctx: MergeContext): boolean {
  const path = normalizeFolder(local.path);
  return normalizedPaths(ctx.pendingFolderPaths).has(path) || normalizedPaths(ctx.dirtyFolderPaths).has(path);
}

function remoteWinsTie(local: Note, remote: CloudNote): boolean {
  if (remote.deleted && !local.deleted) return true;
  if (local.deleted && !remote.deleted) return false;
  return !local.dirty;
}

function metadataHasContent(metadata: OrgNotesMetadata): boolean {
  return (
    Object.keys(metadata.sectionColors).length > 0 ||
    metadata.pinnedNotes.length > 0 ||
    metadata.pinnedFolders.length > 0 ||
    metadata.emptyFolders.length > 0
  );
}

function metadataContentEquals(a: OrgNotesMetadata, b: OrgNotesMetadata): boolean {
  return JSON.stringify(workspaceToCloud({ ...a, updated: '' })) === JSON.stringify(workspaceToCloud({ ...b, updated: '' }));
}

function unionMetadata(local: OrgNotesMetadata, remote: OrgNotesMetadata): OrgNotesMetadata {
  return {
    version: 1,
    updated: newerStamp(local.updated, remote.updated),
    sectionColors: { ...remote.sectionColors, ...local.sectionColors },
    pinnedNotes: unique([...remote.pinnedNotes, ...local.pinnedNotes]),
    pinnedFolders: unique([...remote.pinnedFolders, ...local.pinnedFolders]),
    emptyFolders: unique([...remote.emptyFolders, ...local.emptyFolders]),
  };
}

function newerStamp(a: string, b: string): string {
  return a >= b ? a : b;
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const next: Record<string, string> = {};
  for (const [key, color] of Object.entries(value as Record<string, unknown>)) {
    const path = normalizeFolder(key);
    if (!path || typeof color !== 'string' || !color.trim()) continue;
    next[path] = color.trim();
  }
  return next;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))];
}
