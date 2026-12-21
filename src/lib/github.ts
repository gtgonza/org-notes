import { parseFrontmatter, serializeNoteFile, titleFromBody } from './frontmatter';
import { ORG_NOTES_META_PATH } from './orgNotesMeta';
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
  metadataSha: string | null;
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

export interface BranchHead {
  commitSha: string;
  treeSha: string;
}

export interface TreeChange {
  path: string;
  content: string | null;
}

export type GithubErrorKind = 'auth' | 'rate-limit' | 'conflict' | 'not-found' | 'network' | 'other';

export class GithubError extends Error {
  status: number;
  kind: GithubErrorKind;
  retryAfterMs: number | null;
  constructor(message: string, status: number, kind: GithubErrorKind = classifyStatus(status), retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.kind = kind;
    this.retryAfterMs = retryAfterMs;
  }
}

export function isAuthError(error: unknown): boolean {
  return error instanceof GithubError && error.kind === 'auth';
}

export function isRateLimitError(error: unknown): boolean {
  return error instanceof GithubError && error.kind === 'rate-limit';
}

export function isTransientError(error: unknown): boolean {
  if (error instanceof GithubError) {
    return error.kind === 'network' || error.kind === 'rate-limit' || error.status >= 500 || error.status === 0;
  }
  return error instanceof TypeError;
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
  try {
    return await fetch(`${API}${path}`, {
      ...init,
      headers: { ...headers(token), ...(init?.headers ?? {}) },
    });
  } catch {
    throw new GithubError('Sin conexión con GitHub.', 0, 'network');
  }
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
  let metadataSha: string | null = null;

  for (const entry of entries) {
    if (entry.type === 'tree') {
      folderHints.push(entry.path);
      continue;
    }
    if (entry.type !== 'blob' && entry.type !== 'file') continue;
    if (entry.path === ORG_NOTES_META_PATH) {
      metadataSha = entry.sha;
      continue;
    }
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

  return { files, gitkeeps, folders, metadataSha };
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
  if (!res.ok) throw await githubError(res);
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

export async function getBranchHead(repo: string, branch: string, token: string): Promise<BranchHead | null> {
  const { owner, name } = parseRepo(repo);
  const res = await request(token, `/repos/${owner}/${name}/git/ref/heads/${encodeURIComponent(branch)}`);
  if (res.status === 404 || res.status === 409) {
    const repoRes = await request(token, `/repos/${owner}/${name}`);
    if (repoRes.status === 404) throw new GithubError('No se encontró el repositorio o el token no tiene acceso.', 404, 'not-found');
    if (!repoRes.ok && repoRes.status !== 409) throw await githubError(repoRes);
    return null;
  }
  if (!res.ok) throw await githubError(res);
  const data = (await res.json()) as { object?: { sha?: string } };
  const commitSha = data.object?.sha;
  if (!commitSha) return null;
  const commitRes = await request(token, `/repos/${owner}/${name}/git/commits/${commitSha}`);
  if (!commitRes.ok) throw await githubError(commitRes);
  const commit = (await commitRes.json()) as { tree?: { sha?: string } };
  if (!commit.tree?.sha) return null;
  return { commitSha, treeSha: commit.tree.sha };
}

export async function listRemoteBlobPaths(repo: string, branch: string, token: string): Promise<Set<string>> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  if (res.status === 404 || res.status === 409) {
    const repoRes = await request(token, `/repos/${owner}/${name}`);
    if (repoRes.status === 404) throw new GithubError('No se encontró el repositorio o el token no tiene acceso.', 404, 'not-found');
    if (res.status === 409) return new Set();
    const walked = await listContentsRecursive(repo, branch, token);
    return new Set(walked.filter((entry) => entry.type !== 'tree').map((entry) => entry.path));
  }
  if (!res.ok) throw await githubError(res);
  const data = (await res.json()) as {
    truncated?: boolean;
    tree?: Array<{ path: string; type: string; sha: string }>;
  };
  if (data.truncated) {
    const walked = await listContentsRecursive(repo, branch, token);
    return new Set(walked.filter((entry) => entry.type !== 'tree').map((entry) => entry.path));
  }
  return new Set((data.tree ?? []).filter((entry) => entry.type !== 'tree').map((entry) => entry.path));
}

export function isConflictError(error: unknown): boolean {
  return error instanceof GithubError && (error.kind === 'conflict' || error.status === 409 || error.status === 422);
}

export async function listRemoteTree(repo: string, branch: string, token: string): Promise<RemoteTree> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  if (res.status === 404 || res.status === 409) {
    const repoRes = await request(token, `/repos/${owner}/${name}`);
    if (repoRes.status === 404) throw new GithubError('No se encontró el repositorio o el token no tiene acceso.', 404, 'not-found');
    if (res.status === 409) return { files: [], gitkeeps: [], folders: [], metadataSha: null };
    const walked = await listContentsRecursive(repo, branch, token);
    return treeFromEntries(walked);
  }
  if (!res.ok) throw await githubError(res);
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

export async function getBlobText(repo: string, token: string, sha: string): Promise<string> {
  const { owner, name } = parseRepo(repo);
  const res = await request(token, `/repos/${owner}/${name}/git/blobs/${sha}`);
  if (!res.ok) throw await githubError(res);
  const data = (await res.json()) as { content: string; encoding: string };
  return decodeBase64(data.content);
}

export async function getRemoteNote(
  repo: string,
  branch: string,
  token: string,
  file: RemoteFile,
): Promise<RemoteNote> {
  const raw = file.sha
    ? await getBlobText(repo, token, file.sha)
    : await getRemoteFileText(repo, branch, token, file.path);
  return remoteNoteFromRaw(file, raw, file.sha);
}

export function remoteNoteFromRaw(file: RemoteFile, raw: string, sha: string): RemoteNote {
  const { meta, body } = parseFrontmatter(raw);
  const parsed = parseNotePath(file.path);
  return {
    slug: file.slug || parsed?.slug || slugFromFilename(file.path) || file.path,
    folder: file.folder ?? parsed?.folder ?? '',
    path: file.path,
    sha,
    title: meta.title || titleFromBody(body, file.slug),
    body,
    updated: meta.updated ?? null,
    created: meta.created ?? null,
  };
}

async function getRemoteFileText(repo: string, branch: string, token: string, path: string): Promise<string> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/contents/${encodeGithubPath(path)}?ref=${encodeURIComponent(branch)}`,
  );
  if (!res.ok) throw await githubError(res);
  const data = (await res.json()) as { content: string; encoding: string; sha: string };
  return decodeBase64(data.content);
}

export async function getRemoteMetadata(
  repo: string,
  token: string,
  sha: string | null,
): Promise<{ raw: string; sha: string } | null> {
  if (!sha) return null;
  const raw = await getBlobText(repo, token, sha);
  return { raw, sha };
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
  if (!res.ok) throw await githubError(res);
  const data = (await res.json()) as { content: { sha: string }; commit?: { sha?: string } };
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
  if (!res.ok && res.status !== 404) throw await githubError(res);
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

export function serializeNoteContent(note: {
  title: string;
  body: string;
  created: string;
  updated: string;
}): string {
  return serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    note.body,
  );
}

export async function commitTreeChanges(options: {
  repo: string;
  branch: string;
  token: string;
  changes: TreeChange[];
  message: string;
  expectedHeadSha?: string | null;
}): Promise<{ commitSha: string; blobShas: Record<string, string> }> {
  const remotePaths = await listRemoteBlobPaths(options.repo, options.branch, options.token);
  const changes = dedupeChanges(options.changes).filter((change) => change.content != null || remotePaths.has(change.path));
  if (!changes.length) {
    const head = await getBranchHead(options.repo, options.branch, options.token);
    return { commitSha: head?.commitSha ?? '', blobShas: {} };
  }

  try {
    return await commitWithGitData(options, changes);
  } catch (error) {
    const head = await getBranchHead(options.repo, options.branch, options.token).catch(() => null);
    if (head) throw error;
    return commitWithContentsFallback(options, changes);
  }
}

async function commitWithGitData(
  options: {
    repo: string;
    branch: string;
    token: string;
    message: string;
    expectedHeadSha?: string | null;
  },
  changes: TreeChange[],
): Promise<{ commitSha: string; blobShas: Record<string, string> }> {
  const { owner, name } = parseRepo(options.repo);
  const head = await getBranchHead(options.repo, options.branch, options.token);
  if (options.expectedHeadSha && head && head.commitSha !== options.expectedHeadSha) {
    throw new GithubError('El repositorio remoto cambió. Vuelve a sincronizar.', 409, 'conflict');
  }

  const blobShas: Record<string, string> = {};
  const tree: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string | null }> = [];
  for (const change of changes) {
    if (change.content == null) {
      tree.push({ path: change.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const blobRes = await request(options.token, `/repos/${owner}/${name}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: encodeBase64(change.content), encoding: 'base64' }),
    });
    if (!blobRes.ok) throw await githubError(blobRes);
    const blob = (await blobRes.json()) as { sha: string };
    blobShas[change.path] = blob.sha;
    tree.push({ path: change.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  const treeRes = await request(options.token, `/repos/${owner}/${name}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: head?.treeSha,
      tree,
    }),
  });
  if (!treeRes.ok) throw await githubError(treeRes);
  const createdTree = (await treeRes.json()) as { sha: string };

  const commitRes = await request(options.token, `/repos/${owner}/${name}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: options.message,
      tree: createdTree.sha,
      parents: head ? [head.commitSha] : [],
    }),
  });
  if (!commitRes.ok) throw await githubError(commitRes);
  const commit = (await commitRes.json()) as { sha: string };

  if (head) {
    const refRes = await request(options.token, `/repos/${owner}/${name}/git/refs/heads/${encodeURIComponent(options.branch)}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha, force: false }),
    });
    if (!refRes.ok) throw await githubError(refRes);
  } else {
    const refRes = await request(options.token, `/repos/${owner}/${name}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${options.branch}`, sha: commit.sha }),
    });
    if (!refRes.ok) throw await githubError(refRes);
  }

  return { commitSha: commit.sha, blobShas };
}

async function commitWithContentsFallback(
  options: {
    repo: string;
    branch: string;
    token: string;
    message: string;
  },
  changes: TreeChange[],
): Promise<{ commitSha: string; blobShas: Record<string, string> }> {
  const blobShas: Record<string, string> = {};
  for (const change of changes) {
    if (change.content == null) continue;
    blobShas[change.path] = await putRemoteFile(
      options.repo,
      options.branch,
      options.token,
      change.path,
      change.content,
      null,
      options.message,
    );
  }
  const head = await getBranchHead(options.repo, options.branch, options.token);
  return { commitSha: head?.commitSha ?? '', blobShas };
}

function dedupeChanges(changes: TreeChange[]): TreeChange[] {
  const byPath = new Map<string, TreeChange>();
  for (const change of changes) byPath.set(change.path, change);
  return [...byPath.values()];
}

async function githubError(res: Response): Promise<GithubError> {
  const retryAfterMs = parseRetryAfter(res);
  let apiMessage: string | undefined;
  try {
    const data = (await res.json()) as { message?: string };
    apiMessage = data.message;
  } catch {
    apiMessage = undefined;
  }
  const kind = classifyResponse(res, apiMessage);
  return new GithubError(messageFor(res.status, kind, apiMessage), res.status, kind, retryAfterMs);
}

function classifyResponse(res: Response, apiMessage?: string): GithubErrorKind {
  if (res.status === 401) return 'auth';
  if (res.status === 429) return 'rate-limit';
  if (res.status === 403) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const retryAfter = res.headers.get('retry-after');
    const text = (apiMessage ?? '').toLowerCase();
    if (remaining === '0' || retryAfter || text.includes('rate limit') || text.includes('secondary rate')) {
      return 'rate-limit';
    }
    return 'auth';
  }
  if (res.status === 404) return 'not-found';
  if (res.status === 409 || res.status === 422) return 'conflict';
  if (res.status === 0) return 'network';
  return 'other';
}

function classifyStatus(status: number): GithubErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate-limit';
  if (status === 404) return 'not-found';
  if (status === 409 || status === 422) return 'conflict';
  if (status === 0) return 'network';
  return 'other';
}

function messageFor(status: number, kind: GithubErrorKind, apiMessage?: string): string {
  if (kind === 'auth' && status === 401) return 'Token inválido o caducado.';
  if (kind === 'auth') return 'El token no tiene permiso de Contents (lectura y escritura).';
  if (kind === 'rate-limit') return 'GitHub pidió esperar antes de volver a sincronizar.';
  if (kind === 'conflict') return 'Conflicto al escribir en GitHub. Vuelve a sincronizar.';
  return apiMessage || `Error de GitHub (${status})`;
}

function parseRetryAfter(res: Response): number | null {
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  const reset = res.headers.get('x-ratelimit-reset');
  if (reset && /^\d+$/.test(reset)) {
    const ms = Number(reset) * 1000 - Date.now();
    return ms > 0 ? ms : 1000;
  }
  return null;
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
