import { describe, expect, it } from 'vitest';
import { parseHeadings, parseHeadingLine } from './markdown';
import { hiddenLineSet, nextGlobalFold, toggleFoldedLine } from './fold';
import { extractWikilinks, resolveNote, wikilinkQueryAt } from './wikilinks';
import { computeBacklinks } from './backlinks';
import { extractTags, noteHasTag } from './tags';
import { collectTodos, toggleTodoOnLine } from './todos';
import { searchNotes } from './search';
import { renderMath } from './math';
import { renderMarkdown } from './render';
import { planSync } from './sync';
import { parseFrontmatter, serializeNoteFile } from './frontmatter';
import { slugify } from './slug';
import type { Note } from '../types';

function note(partial: Partial<Note> & Pick<Note, 'id' | 'title' | 'body'>): Note {
  return {
    slug: partial.slug ?? partial.id,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    folder: '',
    deleted: false,
    dirty: false,
    githubSha: null,
    lastSyncedBody: partial.body,
    lastSyncedTitle: partial.title,
    lastSyncedUpdated: '2026-01-01T00:00:00.000Z',
    lastSyncedPath: `${partial.slug ?? partial.id}.md`,
    ...partial,
  };
}

describe('markdown headings', () => {
  it('parses TODO headings and ignores fenced code', () => {
    const body = `# Guía\n\n## TODO Estudiar\n\n\`\`\`\n# no es heading\n\`\`\`\n\n### Cierre\n`;
    const headings = parseHeadings(body);
    expect(headings.map((h) => h.text)).toEqual(['Guía', 'Estudiar', 'Cierre']);
    expect(headings[1].todo).toBe('TODO');
    expect(parseHeadingLine('## DONE Listo')?.todo).toBe('DONE');
  });
});

describe('folding', () => {
  const body = `# Uno\ntexto uno\n## Hijo\ndetalle\n# Dos\nfinal\n`;

  it('hides a subtree when a heading is folded', () => {
    const hidden = hiddenLineSet(body, [0], 'all');
    expect(hidden.has(1)).toBe(true);
    expect(hidden.has(2)).toBe(true);
    expect(hidden.has(3)).toBe(true);
    expect(hidden.has(4)).toBe(false);
  });

  it('cycles global fold levels', () => {
    expect(nextGlobalFold('all')).toBe('overview');
    expect(nextGlobalFold('overview')).toBe('contents');
    expect(nextGlobalFold('contents')).toBe('all');
    const overview = hiddenLineSet(body, [], 'overview');
    expect(overview.has(0)).toBe(false);
    expect(overview.has(4)).toBe(false);
    expect(overview.has(1)).toBe(true);
    const contents = hiddenLineSet(body, [], 'contents');
    expect(contents.has(2)).toBe(false);
    expect(contents.has(3)).toBe(true);
  });

  it('toggles folded lines', () => {
    expect(toggleFoldedLine([], 2)).toEqual([2]);
    expect(toggleFoldedLine([2], 2)).toEqual([]);
  });
});

describe('wikilinks', () => {
  it('extracts links outside code', () => {
    const links = extractWikilinks('Ver [[Inbox]] y `[[no]]` y [[Mínimos cuadrados|OLS]].');
    expect(links.map((l) => l.target)).toEqual(['Inbox', 'Mínimos cuadrados']);
    expect(links[1].alias).toBe('OLS');
  });

  it('resolves by title or slug and detects autocomplete', () => {
    const notes = [note({ id: 'inbox', title: 'Inbox', body: '' })];
    expect(resolveNote('Inbox', notes)?.id).toBe('inbox');
    expect(resolveNote('inbox', notes)?.id).toBe('inbox');
    expect(wikilinkQueryAt('hola [[Gu', 9)).toEqual({ start: 5, query: 'Gu' });
  });
});

describe('backlinks', () => {
  it('builds inbound links with snippets', () => {
    const notes = [
      note({ id: 'a', title: 'A', body: 'Enlace a [[B]] desde A.' }),
      note({ id: 'b', title: 'B', body: 'Sin salida.' }),
    ];
    const backlinks = computeBacklinks(notes);
    expect(backlinks.get('b')?.[0].fromTitle).toBe('A');
    expect(backlinks.get('b')?.[0].snippet).toContain('B');
    expect(backlinks.get('b')?.[0].snippet).not.toContain('[[');
    expect(backlinks.get('a')).toEqual([]);
  });
});

describe('tags and todos', () => {
  it('finds tags and skips heading markers', () => {
    const tags = extractTags('# Título\n\nTexto #estudio y #trabajo.\n');
    expect(tags.map((t) => t.tag)).toEqual(['estudio', 'trabajo']);
    expect(noteHasTag(note({ id: 'n', title: 'N', body: 'hola #Estudio' }), 'estudio')).toBe(true);
  });

  it('collects and toggles todos', () => {
    const notes = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '## TODO Vaciar\n\n- [ ] leche\n- [x] pan\n',
      }),
    ];
    const todos = collectTodos(notes);
    expect(todos.filter((t) => !t.done)).toHaveLength(2);
    expect(toggleTodoOnLine('## TODO Vaciar', 0)).toBe('## DONE Vaciar');
    expect(toggleTodoOnLine('- [ ] leche', 0)).toBe('- [x] leche');
  });
});

describe('search', () => {
  it('ranks title matches above body matches', () => {
    const notes = [
      note({ id: 'ols', title: 'Mínimos cuadrados', body: 'proyección' }),
      note({ id: 'otra', title: 'Otra', body: 'menciona mínimos cuadrados al pasar' }),
    ];
    const hits = searchNotes(notes, 'mínimos');
    expect(hits[0].note.id).toBe('ols');
    expect(searchNotes(notes, 'minimos')[0].note.id).toBe('ols');
  });
});

describe('math and render', () => {
  it('renders valid latex and degrades invalid latex', () => {
    expect(renderMath('x^2', false)).toContain('katex');
    expect(() => renderMath('\\notacommand{', false)).not.toThrow();
    const html = renderMarkdown('Hola $a+b$ y [[Inbox]] #guia\n\n$$\n\\badcommand{\n$$\n', {
      notes: [note({ id: 'inbox', title: 'Inbox', body: '' })],
      foldedLines: [],
      globalFold: 'all',
    });
    expect(html).toContain('wikilink');
    expect(html).toContain('katex');
  });
});

describe('frontmatter and slug', () => {
  it('roundtrips note files', () => {
    const raw = serializeNoteFile({ title: 'Guía rápida', updated: '2026-01-01' }, '# Guía rápida\n');
    const parsed = parseFrontmatter(raw);
    expect(parsed.meta.title).toBe('Guía rápida');
    expect(parsed.body).toContain('# Guía rápida');
    expect(slugify('Mínimos cuadrados')).toBe('minimos-cuadrados');
  });
});

describe('sync planning', () => {
  it('pulls remote-only notes and pushes local-only notes', () => {
    const local = [
      note({
        id: 'nueva',
        title: 'Nueva',
        body: '# Nueva\n',
        githubSha: null,
        lastSyncedBody: null,
        lastSyncedTitle: null,
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'remota',
        folder: '',
        path: 'remota.md',
        sha: 'abc',
        title: 'Remota',
        body: '# Remota\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.pull.map((n) => n.slug)).toEqual(['remota']);
    expect(plan.push.map((n) => n.slug)).toEqual(['nueva']);
    expect(plan.conflicts).toHaveLength(0);
  });

  it('detects conflicts when both sides changed', () => {
    const local = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\nlocal\n',
        githubSha: 'old',
        lastSyncedBody: '# Inbox\nbase\n',
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'inbox',
        folder: '',
        path: 'inbox.md',
        sha: 'new',
        title: 'Inbox',
        body: '# Inbox\nremoto\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0].localBody).toContain('local');
    expect(plan.conflicts[0].remoteBody).toContain('remoto');
  });

  it('does not drop local edits when remote is unchanged', () => {
    const local = [
      note({
        id: 'inbox',
        title: 'Inbox',
        body: '# Inbox\neditado\n',
        githubSha: 'same',
        lastSyncedBody: '# Inbox\nbase\n',
        dirty: true,
      }),
    ];
    const remote = [
      {
        slug: 'inbox',
        folder: '',
        path: 'inbox.md',
        sha: 'same',
        title: 'Inbox',
        body: '# Inbox\nbase\n',
        updated: null,
        created: null,
      },
    ];
    const plan = planSync(local, remote);
    expect(plan.push).toHaveLength(1);
    expect(plan.conflicts).toHaveLength(0);
  });
});
