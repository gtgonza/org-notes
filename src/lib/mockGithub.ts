import { encodeBase64 } from './github';

interface StoredFile {
  content: string;
  sha: string;
}

export interface MockGithubOptions {
  owner?: string;
  repo?: string;
  branch?: string;
  files?: Record<string, string>;
  statusFor?: (info: { method: string; path: string; count: number }) => number | null;
  retryAfter?: string;
  delayMs?: number;
  conflictOnce?: boolean;
  onConflictOnce?: () => void;
}

export interface MockGithub {
  files: Map<string, StoredFile>;
  commits: Array<{ sha: string; message: string; paths: string[] }>;
  calls: Array<{ method: string; path: string }>;
  overlappingWrites: number;
  maxOverlappingWrites: number;
  fetch: typeof fetch;
  setFile: (path: string, content: string) => void;
  deleteFile: (path: string) => void;
}

export function createMockGithub(options: MockGithubOptions = {}): MockGithub {
  const owner = options.owner ?? 'gtgonza';
  const repo = options.repo ?? 'notas-privadas';
  const branch = options.branch ?? 'main';
  const files = new Map<string, StoredFile>();
  const blobs = new Map<string, string>();
  const commits: Array<{ sha: string; message: string; paths: string[] }> = [];
  const calls: Array<{ method: string; path: string }> = [];
  const pendingTrees = new Map<string, Map<string, StoredFile>>();
  const pendingCommits = new Map<string, { treeSha: string; message: string }>();
  let shaCounter = 1;
  let headSha: string | null = null;
  let treeSha: string | null = null;
  let conflictArmed = Boolean(options.conflictOnce);
  let overlappingWrites = 0;
  let maxOverlappingWrites = 0;

  const nextSha = (prefix: string) => `${prefix}${shaCounter++}`;

  const remember = (path: string, content: string, sha = nextSha('blob')) => {
    files.set(path, { content, sha });
    blobs.set(sha, content);
    return sha;
  };

  for (const [path, content] of Object.entries(options.files ?? {})) {
    remember(path, content);
  }
  if (files.size) {
    headSha = nextSha('commit');
    treeSha = nextSha('tree');
    commits.push({ sha: headSha, message: 'seed', paths: [...files.keys()] });
  }

  const json = (status: number, body: unknown, headers?: Record<string, string>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
    });

  const cloneFiles = () => new Map([...files.entries()].map(([path, file]) => [path, { ...file }]));

  const mock: MockGithub = {
    files,
    commits,
    calls,
    overlappingWrites: 0,
    maxOverlappingWrites: 0,
    fetch: async () => new Response(null, { status: 500 }),
    setFile: (path, content) => {
      remember(path, content);
      headSha = nextSha('commit');
      treeSha = nextSha('tree');
      commits.push({ sha: headSha, message: 'remote edit', paths: [path] });
    },
    deleteFile: (path) => {
      files.delete(path);
      headSha = nextSha('commit');
      treeSha = nextSha('tree');
      commits.push({ sha: headSha, message: 'remote delete', paths: [path] });
    },
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = `${url.pathname}${url.search}`;
    calls.push({ method, path });
    const forced = options.statusFor?.({ method, path, count: calls.length }) ?? null;
    if (forced) {
      const headers: Record<string, string> = {};
      if (forced === 429 || forced === 403) {
        if (options.retryAfter) headers['retry-after'] = options.retryAfter;
        if (forced === 429) headers['x-ratelimit-remaining'] = '0';
      }
      return json(forced, { message: forced === 401 ? 'Bad credentials' : forced === 429 ? 'API rate limit exceeded' : 'Forbidden' }, headers);
    }

    const prefix = `/repos/${owner}/${repo}`;
    if (!url.pathname.startsWith(prefix) && url.pathname !== `/repos/${owner}/${repo}`) {
      return json(404, { message: 'Not Found' });
    }

    if (method === 'GET' && url.pathname === prefix) {
      return json(200, { full_name: `${owner}/${repo}`, default_branch: branch });
    }

    if (method === 'GET' && url.pathname === `${prefix}/git/ref/heads/${branch}`) {
      if (!headSha) return json(409, { message: 'Git Repository is empty.' });
      return json(200, { object: { sha: headSha } });
    }

    const commitMatch = url.pathname.match(new RegExp(`^${prefix}/git/commits/([^/]+)$`));
    if (method === 'GET' && commitMatch) {
      const sha = commitMatch[1];
      if (sha === headSha && treeSha) return json(200, { sha, tree: { sha: treeSha } });
      const pending = pendingCommits.get(sha);
      if (pending) return json(200, { sha, tree: { sha: pending.treeSha } });
      if (!treeSha) return json(404, { message: 'Not Found' });
      return json(200, { sha, tree: { sha: treeSha } });
    }

    if (method === 'GET' && url.pathname === `${prefix}/git/trees/${branch}`) {
      if (!headSha) return json(409, { message: 'Git Repository is empty.' });
      return json(200, {
        sha: treeSha,
        truncated: false,
        tree: [...files.entries()].map(([filePath, file]) => ({ path: filePath, type: 'blob', sha: file.sha })),
      });
    }

    const blobMatch = url.pathname.match(new RegExp(`^${prefix}/git/blobs/([^/]+)$`));
    if (method === 'GET' && blobMatch) {
      const content = blobs.get(blobMatch[1]);
      if (content == null) return json(404, { message: 'Not Found' });
      return json(200, { sha: blobMatch[1], encoding: 'base64', content: encodeBase64(content) });
    }

    if (method === 'POST' && url.pathname === `${prefix}/git/blobs`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { content: string; encoding?: string };
      const content = body.encoding === 'base64' ? decode(body.content) : body.content;
      const sha = nextSha('blob');
      blobs.set(sha, content);
      return json(201, { sha });
    }

    if (method === 'POST' && url.pathname === `${prefix}/git/trees`) {
      overlappingWrites += 1;
      maxOverlappingWrites = Math.max(maxOverlappingWrites, overlappingWrites);
      mock.overlappingWrites = overlappingWrites;
      mock.maxOverlappingWrites = maxOverlappingWrites;
      try {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          base_tree?: string;
          tree: Array<{ path: string; sha: string | null }>;
        };
        const nextFiles = body.base_tree ? cloneFiles() : new Map<string, StoredFile>();
        for (const entry of body.tree) {
          if (entry.sha == null) {
            if (!nextFiles.has(entry.path)) {
              return json(422, { message: 'GitRPC::BadObjectState' });
            }
            nextFiles.delete(entry.path);
            continue;
          }
          const content = blobs.get(entry.sha);
          if (content == null) return json(422, { message: 'Invalid blob' });
          nextFiles.set(entry.path, { content, sha: entry.sha });
        }
        const createdTree = nextSha('tree');
        pendingTrees.set(createdTree, nextFiles);
        return json(201, { sha: createdTree });
      } finally {
        overlappingWrites -= 1;
        mock.overlappingWrites = overlappingWrites;
      }
    }

    if (method === 'POST' && url.pathname === `${prefix}/git/commits`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { message: string; tree: string };
      const commitSha = nextSha('commit');
      pendingCommits.set(commitSha, { treeSha: body.tree, message: body.message });
      return json(201, { sha: commitSha });
    }

    if (method === 'PATCH' && url.pathname === `${prefix}/git/refs/heads/${branch}`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { sha: string };
      if (conflictArmed) {
        conflictArmed = false;
        options.onConflictOnce?.();
        mock.setFile('conflicto-remoto.md', '# Remoto\n');
        return json(409, { message: 'Update is not a fast forward' });
      }
      const pending = pendingCommits.get(body.sha);
      const nextFiles = pending ? pendingTrees.get(pending.treeSha) : null;
      if (pending && nextFiles) {
        files.clear();
        for (const [filePath, file] of nextFiles) files.set(filePath, file);
        treeSha = pending.treeSha;
        commits.push({ sha: body.sha, message: pending.message, paths: [...files.keys()] });
      }
      headSha = body.sha;
      return json(200, { object: { sha: headSha } });
    }

    if (method === 'POST' && url.pathname === `${prefix}/git/refs`) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { sha: string };
      const pending = pendingCommits.get(body.sha);
      const nextFiles = pending ? pendingTrees.get(pending.treeSha) : null;
      if (pending && nextFiles) {
        files.clear();
        for (const [filePath, file] of nextFiles) files.set(filePath, file);
        treeSha = pending.treeSha;
        commits.push({ sha: body.sha, message: pending.message, paths: [...files.keys()] });
      }
      headSha = body.sha;
      return json(201, { object: { sha: headSha } });
    }

    const contentsMatch = url.pathname.match(new RegExp(`^${prefix}/contents/(.+)$`));
    if (contentsMatch) {
      const filePath = decodeURIComponent(contentsMatch[1]);
      if (method === 'GET') {
        const file = files.get(filePath);
        if (!file) return json(404, { message: 'Not Found' });
        return json(200, { sha: file.sha, encoding: 'base64', content: encodeBase64(file.content) });
      }
      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { content: string; message: string };
        const content = decode(body.content);
        const sha = remember(filePath, content);
        headSha = nextSha('commit');
        treeSha = nextSha('tree');
        commits.push({ sha: headSha, message: body.message, paths: [filePath] });
        return json(200, { content: { sha }, commit: { sha: headSha } });
      }
      if (method === 'DELETE') {
        files.delete(filePath);
        headSha = nextSha('commit');
        treeSha = nextSha('tree');
        commits.push({ sha: headSha, message: 'delete', paths: [filePath] });
        return json(200, { commit: { sha: headSha } });
      }
    }

    return json(404, { message: `Unhandled ${method} ${path}` });
  };

  mock.fetch = fetchImpl;
  return mock;
}

function decode(content: string): string {
  const binary = atob(content.replace(/\n/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function installMockGithub(mock: MockGithub): void {
  globalThis.fetch = mock.fetch;
}
