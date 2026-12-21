import { describe, expect, it } from 'vitest';
import {
  applySpellReplacement,
  issuesFromLanguageTool,
  maskNoteForSpellcheck,
  reindexSpellIssues,
  resolveSpellIssue,
  spellcheckMask,
  type SpellIssue,
} from './spellcheck';

const SAMPLE = [
  '# Política financiera',
  '',
  'El banco central anunsio un cambio en la taza de interes.',
  'Ver [[Mínimos cuadrados]] y #enap.',
  'La formula $y = X\\beta + \\varepsilon$ no debe revisarse.',
  '$$',
  '\\hat{\\beta}_{OLS} = (X\'X)^{-1} X\'y',
  '$$',
  'Usa `codigoRaro` y:',
  '```js',
  'const teh = "eror"',
  '```',
  'Cierre con [[Inbox|bandeja]].',
].join('\n');

describe('Spanish spellcheck masking', () => {
  it('keeps the exact original length so LanguageTool offsets still map back', () => {
    const masked = maskNoteForSpellcheck(SAMPLE);
    expect(masked).toHaveLength(SAMPLE.length);
    expect(masked.split('\n')).toHaveLength(SAMPLE.split('\n').length);
  });

  it('skips LaTeX, fenced code, inline code, wikilinks, and tags while leaving prose intact', () => {
    const masked = maskNoteForSpellcheck(SAMPLE);
    expect(masked).toContain('El banco central anunsio un cambio en la taza de interes.');
    expect(masked).toContain('# Política financiera');
    expect(masked).not.toContain('[[Mínimos cuadrados]]');
    expect(masked).not.toContain('#enap');
    expect(masked).not.toContain('$y = X\\beta + \\varepsilon$');
    expect(masked).not.toContain('\\hat{\\beta}_{OLS}');
    expect(masked).not.toContain('`codigoRaro`');
    expect(masked).not.toContain('const teh = "eror"');
    expect(masked).not.toContain('[[Inbox|bandeja]]');

    const proseOffset = SAMPLE.indexOf('anunsio');
    expect(masked.slice(proseOffset, proseOffset + 'anunsio'.length)).toBe('anunsio');
    expect(SAMPLE.slice(proseOffset, proseOffset + 'anunsio'.length)).toBe('anunsio');
  });

  it('marks protected regions without shifting later character offsets', () => {
    const mask = spellcheckMask(SAMPLE);
    const wiki = SAMPLE.indexOf('[[Mínimos cuadrados]]');
    const tag = SAMPLE.indexOf('#enap');
    const math = SAMPLE.indexOf('$y = X\\beta');
    const fence = SAMPLE.indexOf('```js');
    const prose = SAMPLE.indexOf('taza');

    expect(mask[wiki]).toBe(true);
    expect(mask[tag]).toBe(true);
    expect(mask[math]).toBe(true);
    expect(mask[fence]).toBe(true);
    expect(mask[prose]).toBe(false);
    expect(SAMPLE[prose]).toBe('t');
  });
});

describe('spellcheck replacement helpers', () => {
  it('applies a replacement at the flagged offset in the original note', () => {
    const offset = SAMPLE.indexOf('anunsio');
    const next = applySpellReplacement(SAMPLE, offset, 'anunsio'.length, 'anunció');
    expect(next).toContain('El banco central anunció un cambio');
    expect(next).toContain('[[Mínimos cuadrados]]');
    expect(next.indexOf('anunció')).toBe(offset);
  });

  it('reindexes later issues after a replacement and drops overlapping ones', () => {
    const first: SpellIssue = {
      id: 'a',
      offset: SAMPLE.indexOf('anunsio'),
      length: 'anunsio'.length,
      snippet: 'anunsio',
      message: 'Ortografía',
      replacements: ['anunció'],
    };
    const second: SpellIssue = {
      id: 'b',
      offset: SAMPLE.indexOf('taza'),
      length: 'taza'.length,
      snippet: 'taza',
      message: 'Ortografía',
      replacements: ['tasa'],
    };
    const overlapping: SpellIssue = {
      id: 'c',
      offset: first.offset + 2,
      length: 3,
      snippet: SAMPLE.slice(first.offset + 2, first.offset + 5),
      message: 'Solape',
      replacements: [],
    };

    const next = applySpellReplacement(SAMPLE, first.offset, first.length, 'anunció');
    const remaining = reindexSpellIssues([first, second, overlapping], first.id, first.offset, first.length, 'anunció');
    expect(remaining.map((issue) => issue.id)).toEqual(['b']);
    expect(next.slice(remaining[0].offset, remaining[0].offset + remaining[0].length)).toBe('taza');
  });

  it('resolves a drifted offset by finding the original snippet again', () => {
    const drifted = `Nota previa.\n${SAMPLE}`;
    const issue = {
      offset: SAMPLE.indexOf('anunsio'),
      length: 'anunsio'.length,
      snippet: 'anunsio',
    };
    const resolved = resolveSpellIssue(drifted, issue);
    expect(resolved).toEqual({
      offset: drifted.indexOf('anunsio'),
      length: 'anunsio'.length,
    });
  });

  it('maps LanguageTool matches onto original snippets and ignores masked regions', () => {
    const offset = SAMPLE.indexOf('anunsio');
    const wiki = SAMPLE.indexOf('Mínimos');
    const issues = issuesFromLanguageTool(SAMPLE, {
      matches: [
        {
          offset,
          length: 'anunsio'.length,
          message: 'Posible error ortográfico.',
          replacements: [{ value: 'anunció' }, { value: 'anuncio' }, { value: 'anuncios' }, { value: 'anunciaba' }, { value: 'extra' }],
        },
        {
          offset: wiki,
          length: 7,
          message: 'No debería aparecer',
          replacements: [{ value: 'Minimos' }],
        },
      ],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.snippet).toBe('anunsio');
    expect(issues[0]?.replacements).toEqual(['anunció', 'anuncio', 'anuncios', 'anunciaba']);
  });
});
