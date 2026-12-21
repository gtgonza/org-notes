import type { Folder } from '../types';
import { liveFolders } from './folders';
import { folderName as pathFolderName, normalizeFolder, parentFolder } from './paths';
import { SECTION_PALETTE } from './sidebarPrefs';

const SECTION_COLORS = SECTION_PALETTE.map((item) => item.value);

export function liveFolderPaths(folders: Folder[]): string[] {
  return liveFolders(folders).map((folder) => folder.path);
}

export function folderName(path: string): string {
  return pathFolderName(path);
}

export function defaultSectionColor(path: string): string {
  const key = normalizeFolder(path);
  if (!key) return '#8a8178';
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return SECTION_COLORS[hash % SECTION_COLORS.length];
}

export function sectionColor(path: string, overrides: Record<string, string> = {}): string {
  const key = normalizeFolder(path);
  const custom = key ? overrides[key] : undefined;
  if (custom) return custom;
  return defaultSectionColor(path);
}

export function sectionLabel(path: string): string {
  const key = normalizeFolder(path);
  return key ? folderName(key) : 'Sin sección';
}

export function topLevelSections(folders: Folder[]): Folder[] {
  return liveFolders(folders).filter((folder) => !folder.path.includes('/'));
}

export function childSections(folders: Folder[], parent: string): Folder[] {
  const root = normalizeFolder(parent);
  if (!root) return [];
  return liveFolders(folders).filter((folder) => parentFolder(folder.path) === root);
}

export function subsectionLabel(path: string, parent: string): string {
  const root = normalizeFolder(parent);
  const current = normalizeFolder(path);
  if (current.startsWith(`${root}/`)) return current.slice(root.length + 1);
  return folderName(current);
}

export function canCreateSubsection(path: string): boolean {
  const key = normalizeFolder(path);
  return Boolean(key) && key.split('/').length < 5;
}

export function folderDepth(path: string): number {
  const key = normalizeFolder(path);
  return key ? key.split('/').length : 0;
}
