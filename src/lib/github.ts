import { parseFrontmatter, serializeNoteFile, titleFromBody } from './frontmatter';
import { encodeGithubPath, folderFromGitkeep, gitkeepPath, parseNotePath } from './paths';
import { slugFromFilename } from './slug';

const API = 'https://api.github.com';

export interface RemoteFile {
  path: string;
  sha: string;
  slug: string;
  folder: string;
}

export interface RemoteGitkeep {
  path: string;
  sha: string;
  folder: string;
}

export interface RemoteTree {
  files: RemoteFile[];
  gitkeeps: RemoteGitkeep[];
  folders: string[];
}

export interface RemoteNote {
  slug: string;
  folder: string;
  path: string;
  sha: string;
  title: string;
  body: string;
  updated: string | null;
  created: string | null;
}

export class GithubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function headers(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export function parseRepo(repo: string): { owner: string; name: string } {
  const cleaned = repo.trim().replace(/^https?:\/\/github.com\//, '').replace(/\.git$/, '');
  const [owner, name] = cleaned.split('/');
  if (!owner || !name) throw new GithubError('Usa el formato owner/repo', 400);
  return { owner, name };
}

async function request(token: string, path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...headers(token), ...(init?.headers ?? {}) },
  });
  return res;
}

function collectFolders(paths: string[]): string[] {
  const set = new Set<string>();
  for (const path of paths) {
    const parts = path.split('/').filter(Boolean);
    parts.pop();
    for (let i = 1; i <= parts.length; i += 1) set.add(parts.slice(0, i).join('/'));
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

export function treeFromEntries(
  entries: Array<{ path: string; type: string; sha: string }>,
): RemoteTree {
  const files: RemoteFile[] = [];
  const gitkeeps: RemoteGitkeep[] = [];
  const folderHints: string[] = [];

  for (const entry of entries) {
    if (entry.type === 'tree') {
      folderHints.push(entry.path);
      continue;
    }
    if (entry.type !== 'blob' && entry.type !== 'file') continue;
    const gitkeepFolder = folderFromGitkeep(entry.path);
    if (gitkeepFolder != null && gitkeepFolder !== '') {
      gitkeeps.push({ path: entry.path, sha: entry.sha, folder: gitkeepFolder });
      continue;
    }
    const parsed = parseNotePath(entry.path);
    if (!parsed) continue;
    files.push({
      path: parsed.path,
      sha: entry.sha,
      slug: parsed.slug,
      folder: parsed.folder,
    });
  }

  const folders = [
    ...new Set([
      ...folderHints,
      ...collectFolders(files.map((file) => file.path)),
      ...gitkeeps.map((item) => item.folder),
      ...collectFolders(gitkeeps.map((item) => item.path)),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'es'));

  return { files, gitkeeps, folders };
}

async function listContentsRecursive(
  repo: string,
  branch: string,
  token: string,
  dir = '',
): Promise<Array<{ path: string; type: string; sha: string }>> {
  const { owner, name } = parseRepo(repo);
  const suffix = dir ? `/${encodeGithubPath(dir)}` : '';
  const res = await request(
    token,
    `/repos/${owner}/${name}/contents${suffix}?ref=${encodeURIComponent(branch)}`,
  );
  if (res.status === 404) return [];
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as Array<{ type: string; name: string; path: string; sha: string }>;
  if (!Array.isArray(data)) return [];
  const entries: Array<{ path: string; type: string; sha: string }> = [];
  for (const item of data) {
    if (item.type === 'dir') {
      entries.push({ path: item.path, type: 'tree', sha: item.sha });
      entries.push(...(await listContentsRecursive(repo, branch, token, item.path)));
    } else {
      entries.push({ path: item.path, type: 'blob', sha: item.sha });
    }
  }
  return entries;
}

export async function listRemoteTree(repo: string, branch: string, token: string): Promise<RemoteTree> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  if (res.status === 404 || res.status === 409) {
    const repoRes = await request(token, `/repos/${owner}/${name}`);
    if (repoRes.status === 404) throw new GithubError('No se encontró el repositorio o el token no tiene acceso.', 404);
    if (res.status === 409) return { files: [], gitkeeps: [], folders: [] };
    const walked = await listContentsRecursive(repo, branch, token);
    return treeFromEntries(walked);
  }
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as {
    truncated?: boolean;
    tree?: Array<{ path: string; type: string; sha: string }>;
  };
  if (data.truncated) {
    const walked = await listContentsRecursive(repo, branch, token);
    return treeFromEntries(walked);
  }
  return treeFromEntries(data.tree ?? []);
}

export async function listMarkdownFiles(repo: string, branch: string, token: string): Promise<RemoteFile[]> {
  const tree = await listRemoteTree(repo, branch, token);
  return tree.files;
}

export async function getRemoteNote(
  repo: string,
  branch: string,
  token: string,
  file: RemoteFile,
): Promise<RemoteNote> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/contents/${encodeGithubPath(file.path)}?ref=${encodeURIComponent(branch)}`,
  );
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as { content: string; encoding: string; sha: string };
  const raw = decodeBase64(data.content);
  const { meta, body } = parseFrontmatter(raw);
  const parsed = parseNotePath(file.path);
  return {
    slug: file.slug || parsed?.slug || slugFromFilename(file.path) || file.path,
    folder: file.folder ?? parsed?.folder ?? '',
    path: file.path,
    sha: data.sha,
    title: meta.title || titleFromBody(body, file.slug),
    body,
    updated: meta.updated ?? null,
    created: meta.created ?? null,
  };
}

export async function putRemoteFile(
  repo: string,
  branch: string,
  token: string,
  path: string,
  content: string,
  sha: string | null,
  message: string,
): Promise<string> {
  const { owner, name } = parseRepo(repo);
  const res = await request(token, `/repos/${owner}/${name}/contents/${encodeGithubPath(path)}`, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: encodeBase64(content),
      branch,
      sha: sha ?? undefined,
    }),
  });
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as { content: { sha: string } };
  return data.content.sha;
}

export async function putRemoteNote(
  repo: string,
  branch: string,
  token: string,
  note: {
    slug: string;
    folder?: string;
    path?: string;
    title: string;
    body: string;
    created: string;
    updated: string;
    sha: string | null;
  },
): Promise<string> {
  const path = note.path ?? (note.folder ? `${note.folder}/${note.slug}.md` : `${note.slug}.md`);
  const content = serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    note.body,
  );
  return putRemoteFile(repo, branch, token, path, content, note.sha, `Actualizar ${path}`);
}

export async function deleteRemotePath(
  repo: string,
  branch: string,
  token: string,
  path: string,
  sha: string,
): Promise<void> {
  const { owner, name } = parseRepo(repo);
  const res = await request(token, `/repos/${owner}/${name}/contents/${encodeGithubPath(path)}`, {
    method: 'DELETE',
    body: JSON.stringify({
      message: `Eliminar ${path}`,
      sha,
      branch,
    }),
  });
  if (!res.ok && res.status !== 404) throw new GithubError(await errorMessage(res), res.status);
}

export async function deleteRemoteNote(
  repo: string,
  branch: string,
  token: string,
  slugOrPath: string,
  sha: string,
): Promise<void> {
  const path = slugOrPath.toLowerCase().endsWith('.md') || slugOrPath.includes('/')
    ? slugOrPath
    : `${slugOrPath}.md`;
  await deleteRemotePath(repo, branch, token, path, sha);
}

export async function putGitkeep(
  repo: string,
  branch: string,
  token: string,
  folder: string,
  sha: string | null,
): Promise<string> {
  const path = gitkeepPath(folder);
  return putRemoteFile(repo, branch, token, path, '\n', sha, `Conservar carpeta ${folder}`);
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    if (res.status === 401) return 'Token inválido o caducado.';
    if (res.status === 403) return 'El token no tiene permiso de Contents (lectura y escritura).';
    if (res.status === 409) return 'Conflicto al escribir en GitHub. Vuelve a sincronizar.';
    return data.message || `Error de GitHub (${res.status})`;
  } catch {
    return `Error de GitHub (${res.status})`;
  }
}

export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

export function decodeBase64(content: string): string {
  const binary = atob(content.replace(/\n/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
