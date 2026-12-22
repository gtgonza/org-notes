import { describe, expect, it } from 'vitest';
import { foldStatusLabel } from './fold';
import { foldTargets, headingHasContent, listItemHasContent, liveHiddenLines } from './liveFold';
import { docToMarkdown, markdownToDoc, roundTripMarkdown } from './liveMarkdown';

const NOTE = `# ENAP - Política financiera

#ENAP #Tarifas

## Propósito del estudio

- ENAP requiere elaborar una política de largo plazo.
- Dicha política debe procurar niveles de endeudamiento.
  **Propuesta de política financiera de largo plazo (Respuesta oficio ord. N.° 1483)**
  - Este documento responde una solicitud.
- La propuesta debe compatibilizar cuatro objetivos:
  1. Mantener la sostenibilidad financiera de largo plazo.
  2. Preservar clasificaciones de riesgo internacionales.

## Cierre

Texto final.
`;

describe('live heading folding', () => {
  it('marks H1, H2 and H3 with nested content as foldable and leaves empty trailing headings closed', () => {
    const body = '# Uno\nintro\n## Dos\ndetalle\n### Tres\nmas\n## Cuatro\n';
    const targets = foldTargets(body, [], 'all').filter((target) => target.kind === 'heading');
    expect(targets.map((target) => [target.level, target.line, target.foldable])).toEqual([
      [1, 0, true],
      [2, 2, true],
      [3, 4, true],
      [2, 6, false],
    ]);
    expect(headingHasContent(body, 0)).toBe(true);
    expect(headingHasContent(body, 6)).toBe(false);
  });

  it('hides nested H2/H3 content until the next sibling heading', () => {
    const body = '# Uno\nintro\n## Dos\ndetalle\n### Tres\nmas\n## Cuatro\nfin\n';
    const hiddenH2 = liveHiddenLines(body, [2], 'all');
    expect(hiddenH2.has(3)).toBe(true);
    expect(hiddenH2.has(4)).toBe(true);
    expect(hiddenH2.has(5)).toBe(true);
    expect(hiddenH2.has(6)).toBe(false);

    const hiddenH1 = liveHiddenLines(body, [0], 'all');
    expect(hiddenH1.has(2)).toBe(true);
    expect(hiddenH1.has(6)).toBe(true);
    expect(hiddenH1.has(7)).toBe(true);
  });
});

describe('live list-item folding', () => {
  it('gives fold toggles to parent bullets and numbered items, not leaf bullets', () => {
    const targets = foldTargets(NOTE, [], 'all').filter((target) => target.kind === 'listItem');
    const byLine = Object.fromEntries(targets.map((target) => [target.line, target.foldable]));
    const lines = NOTE.split('\n');
    const dicha = lines.findIndex((line) => line.includes('Dicha política'));
    const leaf = lines.findIndex((line) => line.includes('ENAP requiere'));
    const nestedLeaf = lines.findIndex((line) => line.includes('Este documento'));
    const numberedParent = lines.findIndex((line) => line.includes('cuatro objetivos'));
    const numberedLeaf = lines.findIndex((line) => line.includes('Mantener la sostenibilidad'));

    expect(byLine[dicha]).toBe(true);
    expect(byLine[numberedParent]).toBe(true);
    expect(byLine[leaf]).toBe(false);
    expect(byLine[nestedLeaf]).toBe(false);
    expect(byLine[numberedLeaf]).toBe(false);
    expect(listItemHasContent(NOTE, dicha)).toBe(true);
    expect(listItemHasContent(NOTE, leaf)).toBe(false);
  });

  it('hides nested bullets, numbered sublists, and extra blocks when a parent item is folded', () => {
    const lines = NOTE.split('\n');
    const dicha = lines.findIndex((line) => line.includes('Dicha política'));
    const hidden = liveHiddenLines(NOTE, [dicha], 'all');
    expect(hidden.has(lines.findIndex((line) => line.includes('Propuesta de política')))).toBe(true);
    expect(hidden.has(lines.findIndex((line) => line.includes('Este documento')))).toBe(true);
    expect(hidden.has(lines.findIndex((line) => line.includes('cuatro objetivos')))).toBe(false);
  });

  it('keeps the fold-state label in sync with heading and list folds', () => {
    expect(foldStatusLabel('all', 0)).toBe('Todo visible');
    expect(foldStatusLabel('all', 2)).toBe('Parcial');
    expect(foldStatusLabel('overview', 0)).toBe('Solo títulos');
    expect(foldStatusLabel('contents', 1)).toBe('Títulos y secciones');
  });
});

describe('markdown round-trip for headings and multi-block lists', () => {
  it('keeps H2/H3 headings outside lists and preserves nested bullets plus continuation blocks', () => {
    const doc = markdownToDoc(NOTE);
    const json = JSON.stringify(doc);
    expect(json).toContain('"type":"heading"');
    expect(json).toContain('"level":2');
    expect(json).toContain('Propuesta de política financiera');
    expect(json).toContain('"type":"orderedList"');

    const lists = (doc.content ?? []).filter((node) => node.type === 'bulletList');
    const dicha = lists[0]?.content?.find((item) => JSON.stringify(item).includes('Dicha política'));
    expect(dicha?.content?.some((child) => child.type === 'paragraph' && JSON.stringify(child).includes('Propuesta'))).toBe(true);
    expect(dicha?.content?.some((child) => child.type === 'bulletList')).toBe(true);

    const once = roundTripMarkdown(NOTE);
    expect(once).toContain('## Propósito del estudio');
    expect(once).toContain('## Cierre');
    expect(once).toContain('  **Propuesta de política financiera de largo plazo (Respuesta oficio ord. N.° 1483)**');
    expect(once).toContain('  - Este documento responde una solicitud.');
    expect(once).toContain('  1. Mantener la sostenibilidad financiera de largo plazo.');
    expect(roundTripMarkdown(once)).toBe(once);
  });

  it('lifts a heading that was nested inside a list item back to a real heading', () => {
    const nested = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Dicha política' }] },
                { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Propuesta' }] },
                {
                  type: 'bulletList',
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Este documento' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const lifted = docToMarkdown(nested);
    expect(lifted).toContain('- Dicha política');
    expect(lifted).toContain('## Propuesta');
    expect(lifted).toContain('- Este documento');
    expect(lifted.indexOf('## Propuesta')).toBeGreaterThan(lifted.indexOf('- Dicha política'));
    expect(lifted.indexOf('- Este documento')).toBeGreaterThan(lifted.indexOf('## Propuesta'));
  });
});
