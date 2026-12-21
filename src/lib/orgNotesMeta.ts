import type { AppSettings, Folder, Note, OrgNotesMetadata } from '../types';
import { emptyFolders } from './folders';
import { nowIso } from './notes';
import { normalizeFolder } from './paths';

export const ORG_NOTES_META_PATH = '.org-notes.json';

export function emptyMetadata(updated = nowIso()): OrgNotesMetadata {
  return {
    version: 1,
    updated,
    sectionColors: {},
    pinnedNotes: [],
    pinnedFolders: [],
    emptyFolders: [],
  };
}

export function metadataFromState(
  settings: Pick<AppSettings, 'sectionColors' | 'pinnedNotes' | 'pinnedFolders'>,
  folders: Folder[],
  notes: Note[],
  updated = nowIso(),
): OrgNotesMetadata {
  return {
    version: 1,
    updated,
    sectionColors: sanitizeColors(settings.sectionColors),
    pinnedNotes: uniqueStrings(settings.pinnedNotes),
    pinnedFolders: uniqueStrings(settings.pinnedFolders.map(normalizeFolder).filter(Boolean)),
    emptyFolders: emptyFolders(folders, notes).map((folder) => folder.path),
  };
}

export function parseMetadata(raw: string): OrgNotesMetadata | null {
  try {
    const parsed = JSON.parse(raw) as Partial<OrgNotesMetadata>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      version: 1,
      updated: typeof parsed.updated === 'string' ? parsed.updated : nowIso(),
      sectionColors: sanitizeColors(parsed.sectionColors),
      pinnedNotes: uniqueStrings(parsed.pinnedNotes),
      pinnedFolders: uniqueStrings((parsed.pinnedFolders ?? []).map(normalizeFolder).filter(Boolean)),
      emptyFolders: uniqueStrings((parsed.emptyFolders ?? []).map(normalizeFolder).filter(Boolean)),
    };
  } catch {
    return null;
  }
}

export function serializeMetadata(metadata: OrgNotesMetadata): string {
  const ordered: OrgNotesMetadata = {
    version: 1,
    updated: metadata.updated,
    sectionColors: sortRecord(sanitizeColors(metadata.sectionColors)),
    pinnedNotes: uniqueStrings(metadata.pinnedNotes),
    pinnedFolders: uniqueStrings(metadata.pinnedFolders),
    emptyFolders: uniqueStrings(metadata.emptyFolders).sort((a, b) => a.localeCompare(b, 'es')),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function metadataEquals(a: OrgNotesMetadata | null | undefined, b: OrgNotesMetadata | null | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return serializeComparable(a) === serializeComparable(b);
}

export function stripDeletedFolders(metadata: OrgNotesMetadata, deleted: Iterable<string>): OrgNotesMetadata {
  const removed = new Set([...deleted].map(normalizeFolder).filter(Boolean));
  const keepPath = (path: string) => {
    const target = normalizeFolder(path);
    if (!target) return true;
    for (const root of removed) {
      if (target === root || target.startsWith(`${root}/`)) return false;
    }
    return true;
  };
  const sectionColors: Record<string, string> = {};
  for (const [path, color] of Object.entries(metadata.sectionColors)) {
    if (keepPath(path)) sectionColors[path] = color;
  }
  return {
    ...metadata,
    sectionColors,
    pinnedFolders: metadata.pinnedFolders.filter(keepPath),
    emptyFolders: metadata.emptyFolders.filter(keepPath),
  };
}

export function metadataHasContent(metadata: OrgNotesMetadata | null | undefined): boolean {
  if (!metadata) return false;
  return (
    Object.keys(metadata.sectionColors).length > 0 ||
    metadata.pinnedNotes.length > 0 ||
    metadata.pinnedFolders.length > 0 ||
    metadata.emptyFolders.length > 0
  );
}

export function mergeMetadata(
  base: OrgNotesMetadata | null,
  local: OrgNotesMetadata,
  remote: OrgNotesMetadata | null,
  options: { localDirty: boolean; lastSynced: boolean },
): OrgNotesMetadata {
  if (!remote) {
    return { ...local, updated: local.updated || nowIso() };
  }
  if (!options.lastSynced) {
    if (!options.localDirty && !metadataHasContent(local)) {
      return remote;
    }
    return mergeThreeWay(emptyMetadata(remote.updated), local, remote);
  }
  if (!options.localDirty) return remote;
  if (base && metadataEquals(remote, base)) return local;
  return mergeThreeWay(base ?? emptyMetadata(), local, remote);
}

function mergeThreeWay(base: OrgNotesMetadata, local: OrgNotesMetadata, remote: OrgNotesMetadata): OrgNotesMetadata {
  return {
    version: 1,
    updated: newerStamp(local.updated, remote.updated),
    sectionColors: mergeColors(base.sectionColors, local.sectionColors, remote.sectionColors, local.updated, remote.updated),
    pinnedNotes: mergeIdLists(base.pinnedNotes, local.pinnedNotes, remote.pinnedNotes),
    pinnedFolders: mergeIdLists(base.pinnedFolders, local.pinnedFolders, remote.pinnedFolders),
    emptyFolders: mergeIdLists(base.emptyFolders, local.emptyFolders, remote.emptyFolders),
  };
}

function mergeColors(
  base: Record<string, string>,
  local: Record<string, string>,
  remote: Record<string, string>,
  localUpdated: string,
  remoteUpdated: string,
): Record<string, string> {
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  const next: Record<string, string> = {};
  const preferLocal = localUpdated >= remoteUpdated;
  for (const key of keys) {
    const baseVal = base[key];
    const localVal = local[key];
    const remoteVal = remote[key];
    if (localVal === remoteVal) {
      if (localVal) next[key] = localVal;
      continue;
    }
    if (localVal === baseVal) {
      if (remoteVal) next[key] = remoteVal;
      continue;
    }
    if (remoteVal === baseVal) {
      if (localVal) next[key] = localVal;
      continue;
    }
    const chosen = preferLocal ? localVal ?? remoteVal : remoteVal ?? localVal;
    if (chosen) next[key] = chosen;
  }
  return next;
}

function mergeIdLists(base: string[], local: string[], remote: string[]): string[] {
  const baseSet = new Set(base);
  const localSet = new Set(local);
  const remoteSet = new Set(remote);
  const addedLocal = new Set(local.filter((id) => !baseSet.has(id)));
  const addedRemote = new Set(remote.filter((id) => !baseSet.has(id)));
  const removedLocal = new Set(base.filter((id) => !localSet.has(id)));
  const removedRemote = new Set(base.filter((id) => !remoteSet.has(id)));
  const next = new Set([...base, ...addedLocal, ...addedRemote]);
  for (const id of removedLocal) {
    if (!addedRemote.has(id)) next.delete(id);
  }
  for (const id of removedRemote) {
    if (!addedLocal.has(id)) next.delete(id);
  }
  for (const id of addedLocal) next.add(id);
  for (const id of addedRemote) next.add(id);
  return [...next];
}

function sanitizeColors(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const next: Record<string, string> = {};
  for (const [key, color] of Object.entries(value as Record<string, unknown>)) {
    const path = normalizeFolder(key);
    if (!path || typeof color !== 'string' || !color.trim()) continue;
    next[path] = color.trim();
  }
  return next;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))];
}

function sortRecord(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b, 'es')));
}

function serializeComparable(metadata: OrgNotesMetadata): string {
  return JSON.stringify({
    sectionColors: sortRecord(sanitizeColors(metadata.sectionColors)),
    pinnedNotes: [...uniqueStrings(metadata.pinnedNotes)].sort(),
    pinnedFolders: [...uniqueStrings(metadata.pinnedFolders)].sort(),
    emptyFolders: [...uniqueStrings(metadata.emptyFolders)].sort(),
  });
}

function newerStamp(a: string, b: string): string {
  return a >= b ? a : b;
}
