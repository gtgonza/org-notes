import type { Folder, Note } from '../types';
import { nowIso } from './notes';
import {
  ancestorFolders,
  isInsideFolder,
  joinFolder,
  normalizeFolder,
  parentFolder,
  replaceFolderPrefix,
  sanitizeFolderSegment,
} from './paths';
import { uniqueSlug } from './slug';

export function liveFolders(folders: Folder[]): Folder[] {
  return folders
    .filter((folder) => !folder.deleted && normalizeFolder(folder.path))
    .sort((a, b) => a.path.localeCompare(b.path, 'es'));
}

export function findFolder(folders: Folder[], path: string): Folder | undefined {
  const target = normalizeFolder(path);
  return folders.find((folder) => normalizeFolder(folder.path) === target);
}

export function uniqueFolderPath(desired: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((path) => normalizeFolder(path)));
  const root = normalizeFolder(desired);
  if (!root) return '';
  if (!used.has(root)) return root;
  const parent = parentFolder(root);
  const name = root.split('/').pop() ?? root;
  let i = 2;
  let candidate = joinFolder(parent, `${name} ${i}`);
  while (used.has(candidate)) {
    i += 1;
    candidate = joinFolder(parent, `${name} ${i}`);
  }
  return candidate;
}

export function deletedFolderPaths(folders: Folder[]): Set<string> {
  return new Set(
    folders.filter((folder) => folder.deleted).map((folder) => normalizeFolder(folder.path)).filter(Boolean),
  );
}

export function isDeletedFolderPath(path: string, deleted: Iterable<string>): boolean {
  const target = normalizeFolder(path);
  if (!target) return false;
  for (const item of deleted) {
    const root = normalizeFolder(item);
    if (!root) continue;
    if (target === root || target.startsWith(`${root}/`)) return true;
  }
  return false;
}

export function createFolder(name: string, existing: Folder[], parent = ''): Folder {
  const segment = sanitizeFolderSegment(name) || 'Carpeta';
  const taken = existing.filter((folder) => !folder.deleted).map((folder) => folder.path);
  const path = uniqueFolderPath(joinFolder(parent, segment), taken);
  const stamp = nowIso();
  const tombstone = existing.find((folder) => folder.deleted && normalizeFolder(folder.path) === path);
  if (tombstone) {
    return {
      ...tombstone,
      path,
      deleted: false,
      dirty: true,
      updated: stamp,
    };
  }
  return {
    path,
    created: stamp,
    updated: stamp,
    deleted: false,
    dirty: true,
    githubSha: null,
  };
}

export function upsertFolder(folders: Folder[], folder: Folder): Folder[] {
  const index = folders.findIndex((item) => normalizeFolder(item.path) === normalizeFolder(folder.path));
  if (index === -1) return [...folders, folder];
  const next = [...folders];
  next[index] = folder;
  return next;
}

export function ensureFolderPath(
  folders: Folder[],
  path: string,
  options: { reviveDeleted?: boolean } = {},
): Folder[] {
  const reviveDeleted = options.reviveDeleted !== false;
  const next = [...folders];
  for (const ancestor of ancestorFolders(path)) {
    const existing = findFolder(next, ancestor);
    if (existing) {
      if (existing.deleted && reviveDeleted) {
        const index = next.findIndex((folder) => folder.path === existing.path);
        next[index] = { ...existing, deleted: false, dirty: true, updated: nowIso() };
      }
      continue;
    }
    const stamp = nowIso();
    next.push({
      path: ancestor,
      created: stamp,
      updated: stamp,
      deleted: false,
      dirty: true,
      githubSha: null,
    });
  }
  return next;
}

export function ensureFoldersFromNotes(folders: Folder[], notes: Note[]): Folder[] {
  let next = folders;
  for (const note of notes) {
    if (note.deleted) continue;
    if (normalizeFolder(note.folder)) next = ensureFolderPath(next, note.folder);
  }
  return next;
}

export function touchFolder(folder: Folder, patch: Partial<Pick<Folder, 'path' | 'deleted' | 'githubSha' | 'dirty'>>): Folder {
  return {
    ...folder,
    ...patch,
    path: normalizeFolder(patch.path ?? folder.path),
    updated: nowIso(),
    dirty: patch.dirty ?? true,
  };
}

export function moveNoteToFolder(note: Note, folder: string, notes: Note[]): Note {
  const dest = normalizeFolder(folder);
  const taken = notes
    .filter((item) => !item.deleted && item.id !== note.id && normalizeFolder(item.folder) === dest)
    .map((item) => item.slug);
  const slug = taken.includes(note.slug) ? uniqueSlug(note.slug, taken) : note.slug;
  return {
    ...note,
    folder: dest,
    slug,
    dirty: true,
    deleted: false,
    updated: nowIso(),
  };
}

export function renamedFolderPath(before: Folder[], after: Folder[], from: string): string {
  const original = before.find((folder) => folder.path === from);
  if (!original) return from;
  const updated = after.find((folder) => folder.created === original.created && !folder.deleted);
  return updated?.path ?? from;
}

export function renameFolder(
  folders: Folder[],
  notes: Note[],
  from: string,
  nextName: string,
): { folders: Folder[]; notes: Note[] } {
  const source = normalizeFolder(from);
  const segment = sanitizeFolderSegment(nextName);
  if (!source || !segment) return { folders, notes };
  const dest = uniqueFolderPath(
    joinFolder(parentFolder(source), segment),
    liveFolders(folders)
      .map((folder) => folder.path)
      .filter((path) => path !== source && !path.startsWith(`${source}/`)),
  );
  if (dest === source) return { folders, notes };

  const stamp = nowIso();
  const nextFolders = folders.map((folder) => {
    if (folder.deleted) return folder;
    if (!isInsideFolder(folder.path, source) && folder.path !== source) return folder;
    return {
      ...folder,
      path: replaceFolderPrefix(folder.path, source, dest),
      updated: stamp,
      dirty: true,
    };
  });
  const livePaths = new Set(nextFolders.filter((folder) => !folder.deleted).map((folder) => folder.path));
  for (const folder of folders) {
    if (folder.deleted) continue;
    if (folder.path !== source && !folder.path.startsWith(`${source}/`)) continue;
    if (livePaths.has(folder.path)) continue;
    if (nextFolders.some((item) => item.path === folder.path && item.deleted)) continue;
    nextFolders.push({
      ...folder,
      deleted: true,
      dirty: true,
      updated: stamp,
    });
  }
  const nextNotes = notes.map((note) => {
    if (note.deleted || !isInsideFolder(note.folder, source)) return note;
    return {
      ...note,
      folder: replaceFolderPrefix(note.folder, source, dest),
      updated: stamp,
      dirty: true,
    };
  });
  return { folders: nextFolders, notes: nextNotes };
}

export function deleteFolder(
  folders: Folder[],
  notes: Note[],
  path: string,
  destination: 'root' | 'parent' = 'root',
): { folders: Folder[]; notes: Note[] } {
  const source = normalizeFolder(path);
  if (!source) return { folders, notes };
  const dest = destination === 'parent' ? parentFolder(source) : '';
  const stamp = nowIso();
  const nextNotes = notes.map((note) => {
    if (note.deleted || !isInsideFolder(note.folder, source)) return note;
    const moved = replaceFolderPrefix(note.folder, source, dest);
    return { ...note, folder: moved, updated: stamp, dirty: true };
  });
  const nextFolders = folders.map((folder) => {
    if (folder.path !== source && !folder.path.startsWith(`${source}/`)) return folder;
    return { ...folder, deleted: true, dirty: true, updated: stamp };
  });
  return { folders: nextFolders, notes: nextNotes };
}

export function folderNoteCount(notes: Note[], folderPath: string): number {
  return notes.filter((note) => !note.deleted && isInsideFolder(note.folder, folderPath)).length;
}

export function notesInFolder(notes: Note[], folderPath: string): Note[] {
  const target = normalizeFolder(folderPath);
  return notes.filter((note) => !note.deleted && normalizeFolder(note.folder) === target);
}

export interface FolderNode {
  path: string;
  name: string;
  children: FolderNode[];
}

export function buildFolderTree(folders: Folder[]): FolderNode[] {
  const live = liveFolders(folders);
  const nodes = new Map<string, FolderNode>();
  for (const folder of live) {
    nodes.set(folder.path, { path: folder.path, name: folder.path.split('/').pop() ?? folder.path, children: [] });
  }
  const roots: FolderNode[] = [];
  for (const folder of live) {
    const node = nodes.get(folder.path);
    if (!node) continue;
    const parent = parentFolder(folder.path);
    if (parent && nodes.has(parent)) nodes.get(parent)!.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list: FolderNode[]) => {
    list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    for (const node of list) sortNodes(node.children);
  };
  sortNodes(roots);
  return roots;
}

export function folderIsEmpty(folders: Folder[], notes: Note[], path: string): boolean {
  const source = normalizeFolder(path);
  const hasNotes = notes.some((note) => !note.deleted && isInsideFolder(note.folder, source));
  const hasChildren = liveFolders(folders).some((folder) => folder.path.startsWith(`${source}/`));
  return !hasNotes && !hasChildren;
}

export function emptyFolders(folders: Folder[], notes: Note[]): Folder[] {
  return liveFolders(folders).filter((folder) => folderIsEmpty(folders, notes, folder.path));
}
