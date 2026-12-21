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

  it('does not render US dollar amounts as KaTeX', () => {
    const html = renderMarkdown('US$ 1.800 a US$ 2.500 millones y $E = mc^2$', {
      notes: [],
      foldedLines: [],
      globalFold: 'all',
    });
    expect(html).toContain('US$ 1.800 a US$ 2.500 millones');
    expect(html).toContain('katex');
    expect(html).not.toMatch(/katex[\s\S]*1\.800/);
  });
});

const ENAP_LIST = `- La propuesta debe compatibilizar cuatro objetivos que deben coexistir a lo largo del ciclo de negocios de la empresa:
    1. Mantener la sostenibilidad financiera de largo plazo.
    2. Preservar clasificaciones de riesgo internacionales en categoría de grado de inversión.
    3. Financiar adecuadamente la continuidad operacional y el desarrollo del negocio.
    4. Generar retornos sostenibles y predecibles para el Estado de Chile.
- Parámetros propuestos:
  - Liquidez: caja mínima de US$ 400 millones.
  - Apalancamiento: deuda financiera EBITDA 2,0x a 2,5x.
- Objetivo de preservación del grado de inversión: constituye uno de los principales objetivos financieros de ENAP.
  - La política financiera deberá gestionarse...`;

function render(body: string, foldedLines: number[] = []) {
  return renderMarkdown(body, {
    notes: [],
    foldedLines,
    globalFold: 'all',
  });
}

describe('nested markdown lists', () => {
  it('nests bullets inside bullets with a fold chevron on the parent', () => {
    const html = render('- padre\n  - hijo\n  - otro\n- hermano');
    expect(html).toContain('<ul>');
    expect(html).toMatch(/<li class="has-children"[^>]*>[\s\S]*padre[\s\S]*<ul>[\s\S]*hijo[\s\S]*otro[\s\S]*<\/ul>/);
    expect(html).toContain('data-action="toggle-fold"');
    expect(html).toContain('hermano');
    expect(html.match(/<ul>/g)?.length).toBe(2);
  });

  it('renders the ENAP numbered sublists inside their parent bullets', () => {
    const html = render(ENAP_LIST);
    expect(html).toContain('cuatro objetivos');
    expect(html).toMatch(/<li class="has-children"[^>]*>[\s\S]*cuatro objetivos[\s\S]*<ol>[\s\S]*sostenibilidad financiera[\s\S]*Estado de Chile[\s\S]*<\/ol>/);
    expect(html).toMatch(/Parámetros propuestos:[\s\S]*<ul>[\s\S]*Liquidez[\s\S]*Apalancamiento[\s\S]*<\/ul>/);
    expect(html).toContain('La política financiera deberá gestionarse');
    expect((html.match(/<ol>/g) ?? []).length).toBe(1);
    expect((html.match(/toggle-fold/g) ?? []).length).toBe(3);
  });

  it('supports mixed markers, tabs, checkboxes, and deeper nesting', () => {
    const html = render('- uno\n\t* dos\n\t\t+ [ ] tres\n    1. cuatro\n        - cinco');
    expect(html).toContain('<ul>');
    expect(html).toContain('<ol>');
    expect(html).toContain('class="task');
    expect(html).toContain('cinco');
    expect(html).toMatch(/uno[\s\S]*<ul>[\s\S]*dos[\s\S]*<ul>[\s\S]*tres/);
    expect(html).toMatch(/cuatro[\s\S]*<ul>[\s\S]*cinco/);
  });

  it('hides nested items and shows a count badge when a parent list line is folded', () => {
    const html = render('- padre\n  - hijo\n  - otro', [0]);
    expect(html).toContain('folded');
    expect(html).toContain('fold-badge');
    expect(html).toContain('>2<');
    expect(html).not.toContain('hijo');
    expect(html).not.toContain('otro');
  });

  it('keeps standard blockquotes and folds > toggle blocks with indented children', () => {
    const quote = render('> cita uno\n> cita dos');
    expect(quote).toContain('<blockquote>');
    expect(quote).toContain('cita uno cita dos');
    expect(quote).not.toContain('toggle-block');

    const open = render('> Detalle\n  línea interna\n  - subítem');
    expect(open).toContain('toggle-block');
    expect(open).toContain('Detalle');
    expect(open).toContain('línea interna');
    expect(open).toContain('subítem');
    expect(open).toContain('toggle-fold');

    const closed = render('> Detalle\n  línea interna\n  - subítem', [0]);
    expect(closed).toContain('toggle-block folded');
    expect(closed).toContain('fold-badge');
    expect(closed).not.toContain('línea interna');
    expect(closed).not.toContain('subítem');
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

