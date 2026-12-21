import { afterEach, describe, expect, it, vi } from 'vitest';
import { commitTreeChanges, decodeBase64, encodeBase64, GithubError, parseRepo } from './github';
import { createMockGithub, installMockGithub } from './mockGithub';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('github helpers', () => {
  it('parses owner/repo and roundtrips utf-8 base64', () => {
    expect(parseRepo('gtgonza/notas-privadas')).toEqual({ owner: 'gtgonza', name: 'notas-privadas' });
    const text = 'Mínimos cuadrados — β̂';
    expect(decodeBase64(encodeBase64(text))).toBe(text);
  });

  it('writes several files as a single Git Data API commit', async () => {
    const mock = createMockGithub({
      files: { 'inbox.md': '# Inbox\n' },
    });
    installMockGithub(mock);
    const before = mock.commits.length;
    const result = await commitTreeChanges({
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
      message: 'Sincronizar notas',
      changes: [
        { path: 'inbox.md', content: '# Inbox\neditado\n' },
        { path: 'Estudio/ols.md', content: '# OLS\n' },
        { path: '.org-notes.json', content: '{}\n' },
      ],
    });
    expect(result.commitSha).toBeTruthy();
    expect(mock.commits.length).toBe(before + 1);
    expect(mock.files.get('inbox.md')?.content).toContain('editado');
    expect(mock.files.get('Estudio/ols.md')?.content).toContain('OLS');
    expect(mock.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
    expect(mock.calls.filter((call) => call.path.includes('/git/commits') && call.method === 'POST')).toHaveLength(1);
  });

  it('creates the first commit on an empty repository', async () => {
    const mock = createMockGithub();
    installMockGithub(mock);
    const result = await commitTreeChanges({
      repo: 'gtgonza/notas-privadas',
      branch: 'main',
      token: 'token',
      message: 'Sincronizar notas',
      changes: [{ path: 'inbox.md', content: '# Inbox\n' }],
    });
    expect(result.commitSha).toBeTruthy();
    expect(mock.files.get('inbox.md')?.content).toContain('Inbox');
  });

  it('classifies auth failures without treating them as network errors', async () => {
    const mock = createMockGithub({
      statusFor: () => 401,
    });
    installMockGithub(mock);
    await expect(
      commitTreeChanges({
        repo: 'gtgonza/notas-privadas',
        branch: 'main',
        token: 'bad',
        message: 'Sincronizar notas',
        changes: [{ path: 'inbox.md', content: '# Inbox\n' }],
      }),
    ).rejects.toMatchObject({ status: 401, kind: 'auth' } satisfies Partial<GithubError>);
  });
});
