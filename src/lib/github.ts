import { parseFrontmatter, serializeNoteFile, titleFromBody } from './frontmatter';
import { filenameForSlug, slugFromFilename } from './slug';

const API = 'https://api.github.com';

export interface RemoteFile {
  path: string;
  sha: string;
  slug: string;
}

export interface RemoteNote {
  slug: string;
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

export async function listMarkdownFiles(repo: string, branch: string, token: string): Promise<RemoteFile[]> {
  const { owner, name } = parseRepo(repo);
  const res = await request(
    token,
    `/repos/${owner}/${name}/contents/?ref=${encodeURIComponent(branch)}`,
  );
  if (res.status === 404) {
    const repoRes = await request(token, `/repos/${owner}/${name}`);
    if (repoRes.status === 404) throw new GithubError('No se encontró el repositorio o el token no tiene acceso.', 404);
    return [];
  }
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as Array<{ type: string; name: string; path: string; sha: string }>;
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item.type === 'file' && item.name.toLowerCase().endsWith('.md'))
    .map((item) => ({
      path: item.path,
      sha: item.sha,
      slug: slugFromFilename(item.name) ?? item.name,
    }));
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
    `/repos/${owner}/${name}/contents/${encodeURIComponent(file.path)}?ref=${encodeURIComponent(branch)}`,
  );
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as { content: string; encoding: string; sha: string };
  const raw = decodeBase64(data.content);
  const { meta, body } = parseFrontmatter(raw);
  return {
    slug: file.slug,
    path: file.path,
    sha: data.sha,
    title: meta.title || titleFromBody(body, file.slug),
    body,
    updated: meta.updated ?? null,
    created: meta.created ?? null,
  };
}

export async function putRemoteNote(
  repo: string,
  branch: string,
  token: string,
  note: { slug: string; title: string; body: string; created: string; updated: string; sha: string | null },
): Promise<string> {
  const { owner, name } = parseRepo(repo);
  const path = filenameForSlug(note.slug);
  const content = serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    note.body,
  );
  const res = await request(token, `/repos/${owner}/${name}/contents/${encodeURIComponent(path)}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: `Actualizar ${path}`,
      content: encodeBase64(content),
      branch,
      sha: note.sha ?? undefined,
    }),
  });
  if (!res.ok) throw new GithubError(await errorMessage(res), res.status);
  const data = (await res.json()) as { content: { sha: string } };
  return data.content.sha;
}

export async function deleteRemoteNote(
  repo: string,
  branch: string,
  token: string,
  slug: string,
  sha: string,
): Promise<void> {
  const { owner, name } = parseRepo(repo);
  const path = filenameForSlug(slug);
  const res = await request(token, `/repos/${owner}/${name}/contents/${encodeURIComponent(path)}`, {
    method: 'DELETE',
    body: JSON.stringify({
      message: `Eliminar ${path}`,
      sha,
      branch,
    }),
  });
  if (!res.ok && res.status !== 404) throw new GithubError(await errorMessage(res), res.status);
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
