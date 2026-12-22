import { describe, expect, it } from 'vitest';
import { markdownToDoc, docToMarkdown } from './liveMarkdown';
import {
  markdownLinesToPlain,
  normalizePastedHTML,
  normalizePastedText,
  normalizeProseMarkdown,
} from './whitespace';

const PDF_PASTE = `Este documento responde una solicitud (oficio ord. N.° 1483) del ministerio de Hacienda y Energía que solicitaron una política
 financiera de largo plazo   que establezca criterios de caja mínima, límites de endeudamiento, rango objetivo de
Deuda/EBITDA, financiamiento de inversiones, dividendos, distribución de utilidades desde filiales y coligadas hacia ENAP
matriz, y eventuales retenciones o capitalizaciones de utilidades.`;

describe('prose whitespace normalization', () => {
  it('collapses repeated spaces and converts non-breaking spaces outside code and math', () => {
    expect(normalizeProseMarkdown('largo plazo   que establezca')).toBe('largo plazo que establezca');
    expect(normalizeProseMarkdown('N.\u00a01483 y caja\u00a0mínima')).toBe('N. 1483 y caja mínima');
    expect(normalizeProseMarkdown('usa `codigo   con  espacios` y $a  +  b$')).toBe('usa `codigo   con  espacios` y $a  +  b$');
  });

  it('joins Markdown continuation lines and drops the leading wrap space', () => {
    const joined = markdownLinesToPlain([
      'Este documento responde una solicitud',
      ' financiera de largo plazo   que establezca criterios',
    ]);
    expect(joined.text).toBe('Este documento responde una solicitud financiera de largo plazo que establezca criterios');
    expect(joined.text.startsWith(' ')).toBe(false);
  });
});

describe('pasted PDF and Word whitespace', () => {
  it('turns wrapped PDF lines into one clean paragraph', () => {
    const clean = normalizePastedText(PDF_PASTE);
    expect(clean).not.toMatch(/\n /);
    expect(clean).not.toMatch(/ {2,}/);
    expect(clean).toContain('política financiera de largo plazo que establezca');
    expect(clean.split('\n')).toHaveLength(1);
  });

  it('keeps fenced code spacing when Markdown is pasted', () => {
    const pasted = 'Intro  con   espacios\n\n```\nkeep   these\n  indented\n```\n';
    const clean = normalizePastedText(pasted);
    expect(clean).toContain('Intro con espacios');
    expect(clean).toContain('keep   these\n  indented');
  });

  it('does not rewrite code-block paste', () => {
    expect(normalizePastedText('  keep   me\n', { inCode: true })).toBe('  keep   me\n');
  });

  it('normalizes Word HTML spaces and breaks outside code', () => {
    const html = '<p>largo&nbsp;plazo   que<br>establezca</p><pre>keep   me</pre>';
    const clean = normalizePastedHTML(html);
    expect(clean).toContain('largo plazo que establezca');
    expect(clean).toContain('keep   me');
    expect(clean).not.toContain('<br>');
  });
});

describe('markdown loader whitespace', () => {
  it('loads wrapped list continuations as one flush paragraph', () => {
    const markdown = `- Este documento responde una solicitud (oficio ord. N.° 1483) del ministerio de Hacienda y Energía que solicitaron una política
  financiera de largo plazo   que establezca criterios de caja mínima
  Deuda/EBITDA, financiamiento de inversiones.
`;
    const doc = markdownToDoc(markdown);
    const item = doc.content?.[0]?.content?.[0];
    expect(item?.content).toHaveLength(1);
    const text = item?.content?.[0]?.content?.map((node) => node.text ?? '').join('') ?? '';
    expect(text.startsWith(' ')).toBe(false);
    expect(text).toContain('política financiera de largo plazo que establezca');
    expect(text).not.toMatch(/ {2,}/);
    expect(text).not.toContain('\n');
  });

  it('loads paragraph continuation lines without preserving the newline or leading spaces', () => {
    const doc = markdownToDoc('Hola mundo\n  sigue   el párrafo\n');
    const text = doc.content?.[0]?.content?.map((node) => node.text ?? '').join('') ?? '';
    expect(text).toBe('Hola mundo sigue el párrafo');
  });

  it('preserves fenced code block whitespace on load and round-trip', () => {
    const markdown = '```\n  indented   code\n```\n';
    const doc = markdownToDoc(markdown);
    expect(doc.content?.[0]?.content?.[0]?.text).toBe('  indented   code');
    expect(docToMarkdown(doc)).toContain('  indented   code');
  });
});
