import { describe, expect, it } from 'vitest';
import { applySpellReplacement } from './spellcheck';
import { findMathMatches } from './inlineMath';
import { restoreSelection, shouldApplyExternalBody } from './editorSync';
import { docToMarkdown, markdownToDoc, roundTripMarkdown } from './liveMarkdown';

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

const ENAP_NOTE = `# ENAP

La inversión estimada va de US$ 1.800 a US$ 2.500 millones.

${ENAP_LIST}

- [ ] Revisar el modelo #enap @2026-12-22
- [x] Leer [[Guía rápida]]

La energía en reposo es $E = mc^2$ y el área $x^2 + y^2$.
`;

function typesOf(markdown: string): string[] {
  const walk = (node: { type: string; content?: { type: string; content?: unknown[] }[] }): string[] => {
    const nested = (node.content ?? []).flatMap((child) => walk(child as { type: string; content?: { type: string }[] }));
    return [node.type, ...nested];
  };
  return walk(markdownToDoc(markdown));
}

describe('inline math and currency', () => {
  it('does not treat US dollar amounts as inline LaTeX', () => {
    const text = 'US$ 1.800 a US$ 2.500 millones';
    expect(findMathMatches(text)).toEqual([]);
    const doc = markdownToDoc(text);
    expect(JSON.stringify(doc)).not.toContain('inlineMath');
    expect(docToMarkdown(doc)).toContain('US$ 1.800 a US$ 2.500 millones');
  });

  it('parses real inline and display equations', () => {
    expect(findMathMatches('La energía $E = mc^2$ importa.').map((match) => match.latex)).toEqual(['E = mc^2']);
    expect(findMathMatches('$x^2 + y^2$').map((match) => match.latex)).toEqual(['x^2 + y^2']);
    const display = markdownToDoc('$$\n\\hat{\\beta}\n$$');
    expect(display.content?.[0]?.type).toBe('blockMath');
  });
});

describe('markdown live editor round-trip', () => {
  it('round-trips headings, nested ENAP lists, tasks, tags, wikilinks, dates, and math', () => {
    const doc = markdownToDoc(ENAP_NOTE);
    const json = JSON.stringify(doc);
    expect(json).toContain('"type":"heading"');
    expect(json).toContain('"type":"orderedList"');
    expect(json).toContain('"type":"bulletList"');
    expect(json).toContain('"type":"taskItem"');
    expect(json).toContain('"checked":true');
    expect(json).toContain('"type":"wikiLink"');
    expect(json).toContain('"type":"tag"');
    expect(json).toContain('"type":"dueDate"');
    expect(json).toContain('"latex":"E = mc^2"');
    expect(json).not.toContain('"latex":" 1.800');
    expect(json).toContain('US$ 1.800 a US$ 2.500 millones');

    const once = docToMarkdown(doc);
    expect(once).toContain('# ENAP');
    expect(once).toContain('US$ 1.800 a US$ 2.500 millones');
    expect(once).toContain('$E = mc^2$');
    expect(once).toContain('[[Guía rápida]]');
    expect(once).toContain('#enap');
    expect(once).toContain('@2026-12-22');
    expect(once).toContain('- [ ] Revisar el modelo');
    expect(once).toContain('- [x] Leer');
    expect(once).toMatch(/cuatro objetivos[\s\S]*1\. Mantener la sostenibilidad/);
    expect(once).toContain('Liquidez: caja mínima de US$ 400 millones.');

    const twice = roundTripMarkdown(once);
    expect(twice).toBe(once);
    expect(typesOf(once)).toEqual(typesOf(ENAP_NOTE));
  });

  it('keeps TODO headings and nested mixed markers', () => {
    const body = '## TODO Revisar modelo #estudio @2026-12-23\n\n- uno\n\t* dos\n\t\t+ [ ] tres\n    1. cuatro\n';
    const markdown = roundTripMarkdown(body);
    expect(markdown).toContain('## TODO Revisar modelo');
    expect(markdown).toContain('#estudio');
    expect(markdown).toContain('@2026-12-23');
    expect(markdown).toContain('- [ ] tres');
    expect(markdown).toContain('1. cuatro');
    expect(JSON.stringify(markdownToDoc(markdown))).toContain('"todo":"TODO"');
  });
});

describe('external updates and Ortografía sync', () => {
  it('ignores the editor echoing its own markdown and applies a remote body', () => {
    const local = roundTripMarkdown('# Nota\n\nHola mundo\n');
    expect(
      shouldApplyExternalBody({
        incoming: local,
        lastEmitted: local,
        currentEditorMarkdown: local,
      }),
    ).toBe(false);

    const remote = roundTripMarkdown('# Nota\n\nHola desde el teléfono\n');
    expect(
      shouldApplyExternalBody({
        incoming: remote,
        lastEmitted: local,
        currentEditorMarkdown: local,
      }),
    ).toBe(true);
    expect(docToMarkdown(markdownToDoc(remote))).toContain('Hola desde el teléfono');
  });

  it('applies an Ortografía replacement into markdown the live editor can reload', () => {
    const body = 'El informe de ENAP menciona la taza de interes.';
    const offset = body.indexOf('taza');
    const next = applySpellReplacement(body, offset, 'taza'.length, 'tasa');
    expect(next).toContain('la tasa de interes');
    const reloaded = docToMarkdown(markdownToDoc(next));
    expect(reloaded).toContain('la tasa de interes');
    expect(reloaded).not.toContain('taza');
    expect(
      shouldApplyExternalBody({
        incoming: next,
        lastEmitted: body,
        currentEditorMarkdown: roundTripMarkdown(body),
      }),
    ).toBe(true);
  });

  it('keeps a local caret inside the document after an external reload', () => {
    expect(restoreSelection({ from: 8, to: 12 }, 20)).toEqual({ from: 8, to: 12 });
    expect(restoreSelection({ from: 40, to: 44 }, 10)).toEqual({ from: 10, to: 10 });
  });
});

it('keeps an unmatched display delimiter from swallowing later note blocks', () => {
  const doc = markdownToDoc('$$\ntexto\n\n# Sección\n\n- Pendiente\n');
  expect(doc.content?.map(node => node.type)).toEqual(['paragraph', 'heading', 'bulletList']);
});

it('preserves separate Enter paragraphs while still joining soft Markdown wraps', () => {
  const doc = markdownToDoc('uno\ndos\n\ntres');
  for (const child of doc.content ?? []) delete child.attrs;
  expect(docToMarkdown(doc)).toBe('uno dos\n\ntres\n');
});
