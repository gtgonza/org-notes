export function normalizeFolder(path: string | null | undefined): string {
  return (path ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/');
}

export function sanitizeFolderSegment(name: string): string {
  return name
    .replace(/[\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function folderName(path: string): string {
  const parts = normalizeFolder(path).split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

export function parentFolder(path: string): string {
  const parts = normalizeFolder(path).split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

export function ancestorFolders(path: string): string[] {
  const parts = normalizeFolder(path).split('/').filter(Boolean);
  const out: string[] = [];
  for (let i = 1; i <= parts.length; i += 1) {
    out.push(parts.slice(0, i).join('/'));
  }
  return out;
}

export function joinFolder(parent: string, name: string): string {
  const segment = sanitizeFolderSegment(name);
  const root = normalizeFolder(parent);
  if (!segment) return root;
  return root ? `${root}/${segment}` : segment;
}

export function isInsideFolder(noteFolder: string, folderPath: string): boolean {
  const folder = normalizeFolder(noteFolder);
  const target = normalizeFolder(folderPath);
  if (!target) return true;
  return folder === target || folder.startsWith(`${target}/`);
}

export function replaceFolderPrefix(path: string, from: string, to: string): string {
  const current = normalizeFolder(path);
  const source = normalizeFolder(from);
  const dest = normalizeFolder(to);
  if (!source) return current;
  if (current === source) return dest;
  if (current.startsWith(`${source}/`)) {
    const rest = current.slice(source.length + 1);
    return dest ? `${dest}/${rest}` : rest;
  }
  return current;
}

export function notePath(note: { folder?: string | null; slug: string }): string {
  const folder = normalizeFolder(note.folder);
  return folder ? `${folder}/${note.slug}.md` : `${note.slug}.md`;
}

export function parseNotePath(path: string): { folder: string; slug: string; path: string } | null {
  const cleaned = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned.toLowerCase().endsWith('.md')) return null;
  const parts = cleaned.split('/').filter(Boolean);
  const file = parts.pop();
  if (!file) return null;
  const slug = file.slice(0, -3);
  if (!slug) return null;
  const folder = parts.join('/');
  return { folder, slug, path: folder ? `${folder}/${slug}.md` : `${slug}.md` };
}

export function gitkeepPath(folder: string): string {
  const normalized = normalizeFolder(folder);
  return normalized ? `${normalized}/.gitkeep` : '.gitkeep';
}

export function encodeGithubPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');
}

export function folderFromGitkeep(path: string): string | null {
  const cleaned = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned === '.gitkeep') return '';
  if (!cleaned.endsWith('/.gitkeep')) return null;
  return normalizeFolder(cleaned.slice(0, -'/.gitkeep'.length));
}
