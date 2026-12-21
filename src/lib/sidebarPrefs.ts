import { normalizeFolder, replaceFolderPrefix } from './paths';

export const SECTION_PALETTE = [
  { id: 'terracota', label: 'Terracota', value: '#9a5c3e' },
  { id: 'oliva', label: 'Oliva', value: '#6b7c5a' },
  { id: 'pizarra', label: 'Pizarra', value: '#5c6f8a' },
  { id: 'arena', label: 'Arena', value: '#8a6a4f' },
  { id: 'ciruela', label: 'Ciruela', value: '#7a5c6e' },
  { id: 'salvia', label: 'Salvia', value: '#4f7a72' },
  { id: 'oxido', label: 'Óxido', value: '#8b5e4a' },
  { id: 'mostaza', label: 'Mostaza', value: '#8a7340' },
] as const;

export const UNFILED_COLLAPSE_KEY = '';
export const PINNED_COLLAPSE_KEY = '__destacadas__';

export function isPaletteColor(value: string): boolean {
  return SECTION_PALETTE.some((item) => item.value === value);
}

export function toggleCollapsedPath(collapsed: string[], path: string): string[] {
  return collapsed.includes(path) ? collapsed.filter((item) => item !== path) : [...collapsed, path];
}

export function expandFolderPath(collapsed: string[], path: string): string[] {
  const target = normalizeFolder(path);
  const ancestors = target
    ? target.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'))
    : [UNFILED_COLLAPSE_KEY];
  return collapsed.filter((item) => !ancestors.includes(item));
}

export function remapFolderRecord<T>(record: Record<string, T>, from: string, to: string): Record<string, T> {
  const source = normalizeFolder(from);
  const dest = normalizeFolder(to);
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === source || key.startsWith(`${source}/`)) {
      next[replaceFolderPrefix(key, source, dest)] = value;
    } else {
      next[key] = value;
    }
  }
  return next;
}

export function remapFolderList(list: string[], from: string, to: string): string[] {
  const source = normalizeFolder(from);
  const dest = normalizeFolder(to);
  return [...new Set(list.map((item) => {
    if (item === source || item.startsWith(`${source}/`)) return replaceFolderPrefix(item, source, dest);
    return item;
  }))];
}

export function dropFolderKeys<T>(record: Record<string, T>, path: string): Record<string, T> {
  const source = normalizeFolder(path);
  if (!source) return { ...record };
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === source || key.startsWith(`${source}/`)) continue;
    next[key] = value;
  }
  return next;
}

export function dropFolderList(list: string[], path: string): string[] {
  const source = normalizeFolder(path);
  return list.filter((item) => item !== source && !item.startsWith(`${source}/`));
}

export function togglePinnedId(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

export function hasPinnedItems(pinnedNotes: string[], pinnedFolders: string[]): boolean {
  return pinnedNotes.length > 0 || pinnedFolders.length > 0;
}
