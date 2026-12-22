import { describe, expect, it } from 'vitest';
import { indentListRange, moveListRange, selectedListLineRange } from './listIndent';
import { markdownToDoc, roundTripMarkdown } from './liveMarkdown';

const MIXED = `- Política de liquidez y caja mínima:
1. La liquidez es la primera línea de defensa financiera.
2. La liquidez comprende caja disponible.
3. La protección principal debe ser la caja propia.
4. La metodología de la caja mínima se revisará periódicamente.
`;

describe('mixed list indent', () => {
  it('nests a numbered list under the preceding bullet and preserves numbering', () => {
    const indented = indentListRange(MIXED, 1, 4, 1);
    expect(indented).toBe(`- Política de liquidez y caja mínima:
  1. La liquidez es la primera línea de defensa financiera.
  2. La liquidez comprende caja disponible.
  3. La protección principal debe ser la caja propia.
  4. La metodología de la caja mínima se revisará periódicamente.
`);
    const doc = markdownToDoc(indented ?? '');
    const bullet = doc.content?.find((node) => node.type === 'bulletList');
    const nested = bullet?.content?.[0]?.content?.find((node) => node.type === 'orderedList');
    expect(nested?.content).toHaveLength(4);
    expect(roundTripMarkdown(indented ?? '')).toContain('  1. La liquidez es la primera línea de defensa financiera.');
  });

  it('outdents the nested numbered items back to a sibling ordered list', () => {
    const indented = indentListRange(MIXED, 1, 4, 1) ?? '';
    const outdented = indentListRange(indented, 1, 4, -1);
    expect(outdented).toBe(MIXED);
  });

  it('indents a bullet under a preceding numbered item', () => {
    const body = '1. Primero\n- detalle\n- otro\n';
    expect(indentListRange(body, 1, 2, 1)).toBe('1. Primero\n  - detalle\n  - otro\n');
  });

  it('finds a multi-item selection range from item text', () => {
    expect(selectedListLineRange(MIXED, [
      'La liquidez es la primera línea de defensa financiera.',
      'La metodología de la caja mínima se revisará periódicamente.',
    ])).toEqual({ start: 1, end: 4 });
  });
});

describe('moving list items', () => {
  it('moves a numbered item down with Alt-style reordering', () => {
    const moved = moveListRange(MIXED, 1, 1, 1);
    expect(moved).toContain('1. La liquidez comprende caja disponible.\n2. La liquidez es la primera línea de defensa financiera.');
  });
});
