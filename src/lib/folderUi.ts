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

export interface SectionMenuItem {
  value: string;
  label: string;
  pathLabel: string;
  depth: number;
}

export function hierarchicalSectionItems(
  paths: string[],
  options: { includeAll?: boolean } = {},
): SectionMenuItem[] {
  const unique = new Set(paths.map((path) => normalizeFolder(path)).filter(Boolean));
  for (const path of [...unique]) {
    for (const ancestor of path.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'))) {
      unique.add(ancestor);
    }
  }
  const children = new Map<string, string[]>();
  for (const path of unique) {
    const parent = parentFolder(path);
    const list = children.get(parent) ?? [];
    list.push(path);
    children.set(parent, list);
  }
  for (const list of children.values()) {
    list.sort((a, b) => folderName(a).localeCompare(folderName(b), 'es'));
  }

  const items: SectionMenuItem[] = [];
  if (options.includeAll) {
    items.push({
      value: '*',
      label: 'Todas las secciones',
      pathLabel: 'Todas las secciones',
      depth: 0,
    });
  }
  items.push({
    value: '',
    label: 'Sin sección',
    pathLabel: 'Sin sección',
    depth: 0,
  });

  const walk = (parent: string, depth: number) => {
    for (const path of children.get(parent) ?? []) {
      items.push({
        value: path,
        label: folderName(path),
        pathLabel: path.replaceAll('/', ' / '),
        depth,
      });
      walk(path, depth + 1);
    }
  };
  walk('', 1);
  return items;
}
