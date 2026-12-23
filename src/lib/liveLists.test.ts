import { schema } from './editorTestSchema';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { splitListItem } from '@tiptap/pm/schema-list';
import { describe, expect, it } from 'vitest';
import { foldTargets, markdownLineAtDocPos } from './liveFold';
import { enterListItem, joinListForward, moveListItems } from './liveLists';
import { docToMarkdown, markdownToDoc, roundTripMarkdown } from './liveMarkdown';
import {
  indentListItems,
  outdentListItems,
  outdentOnBackspace,
  selectedListItems,
} from './liveLists';

const USER_NOTE = `# Política financiera

La inversión estimada va de US$ 1.800 a US$ 2.500 millones.

- Política de liquidez y caja mínima:
  1. La liquidez es la "primera línea de defensa financiera". Debe cubrir el ciclo operacional.
  2. La liquidez comprende caja disponible, inversiones financieras líquidas.
  3. La protección principal debe ser la caja propia.
  4. La metodología de la caja mínima se revisará periódicamente.
  5. La política considera una caja mínima del orden de US$ 400 MM.
- Endeudamiento y estructura financiera objetivo:
1. 
`;

function markdownOf(state: EditorState): string {
  return docToMarkdown(state.doc.toJSON() as never);
}

function stateFromMarkdown(markdown: string, needle: string | null, atStart = false): EditorState {
  const doc = PMNode.fromJSON(schema, markdownToDoc(markdown));
  let pos = 1;
  if (needle == null) {
    doc.descendants((node, nodePos) => {
      if (node.type.name === 'paragraph' && node.textContent === '') pos = nodePos + 1;
    });
  } else {
    doc.descendants((node, nodePos) => {
      if (node.isText && node.text?.includes(needle)) pos = atStart ? nodePos : nodePos + node.text.length;
    });
  }
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, pos),
    plugins: [history()],
  });
}

function apply(
  state: EditorState,
  command: (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean,
): { ok: boolean; state: EditorState } {
  let next = state;
  const ok = command(state, (tr) => {
    next = state.apply(tr);
  });
  return { ok, state: next };
}

function nestedOrderedStart(markdown: string, parentText: string): number | undefined {
  const doc = markdownToDoc(markdown);
  const walk = (node: { type?: string; content?: unknown[]; attrs?: Record<string, unknown> }): number | undefined => {
    if (node.type === 'listItem' && JSON.stringify(node).includes(parentText)) {
      const nested = (node.content as Array<{ type?: string; attrs?: { start?: number } }> | undefined)?.find((child) => child.type === 'orderedList');
      if (nested) return nested.attrs?.start ?? 1;
    }
    for (const child of (node.content ?? []) as Array<{ type?: string; content?: unknown[]; attrs?: Record<string, unknown> }>) {
      const found = walk(child);
      if (found != null) return found;
    }
    return undefined;
  };
  return walk(doc);
}

describe('live list indent and outdent', () => {
  it('nests the empty 1. under Endeudamiento and leaves the Política sublist untouched', () => {
    const state = stateFromMarkdown(USER_NOTE, null);
    expect(selectedListItems(state)[0]?.node.textContent).toBe('');
    const result = apply(state, indentListItems);
    expect(result.ok).toBe(true);
    const markdown = markdownOf(result.state);
    expect(markdown).toContain(`- Política de liquidez y caja mínima:
  1. La liquidez es la "primera línea de defensa financiera". Debe cubrir el ciclo operacional.
  2. La liquidez comprende caja disponible, inversiones financieras líquidas.
  3. La protección principal debe ser la caja propia.
  4. La metodología de la caja mínima se revisará periódicamente.
  5. La política considera una caja mínima del orden de US$ 400 MM.
- Endeudamiento y estructura financiera objetivo:
  1.`);
    expect(markdown).not.toContain('    2. La liquidez comprende');
    expect(result.state.selection.$from.parent.textContent).toBe('');
    expect(result.state.selection.$from.node(-1).type.name).toBe('listItem');
    expect(nestedOrderedStart(markdown, 'Endeudamiento')).toBe(1);
  });

  it('indents a non-empty 1. under the preceding bullet when another numbered sublist exists above', () => {
    const body = `- Política de liquidez y caja mínima:
  1. La liquidez es la primera línea.
  2. La liquidez comprende caja.
  3. La protección principal.
  4. La metodología.
- Endeudamiento y estructura financiera objetivo:
1. Revisar covenants.
`;
    const result = apply(stateFromMarkdown(body, 'Revisar covenants.'), indentListItems);
    expect(markdownOf(result.state)).toContain(`- Endeudamiento y estructura financiera objetivo:
  1. Revisar covenants.`);
    expect(markdownOf(result.state)).toContain('  2. La liquidez comprende caja.');
    expect(result.state.selection.$from.parent.textContent).toBe('Revisar covenants.');
  });

  it('indents 2. under 1. as a nested 1. and renumbers the remaining siblings', () => {
    const result = apply(stateFromMarkdown('1. uno\n2. dos\n3. tres\n4. cuatro\n', 'dos'), indentListItems);
    const markdown = markdownOf(result.state);
    expect(markdown).toBe('1. uno\n  1. dos\n2. tres\n3. cuatro\n');
    expect(nestedOrderedStart(markdown, 'uno')).toBe(1);
    expect(result.state.selection.$from.parent.textContent).toBe('dos');
  });

  it('nests a multi-item selection of 1. through 4. under the preceding bullet', () => {
    const body = '- Padre\n1. uno\n2. dos\n3. tres\n4. cuatro\n';
    const doc = PMNode.fromJSON(schema, markdownToDoc(body));
    let from = 1;
    let to = 1;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === 'uno') from = pos;
      if (node.isText && node.text === 'cuatro') to = pos + node.text.length;
    });
    const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, from, to), plugins: [history()] });
    const result = apply(state, indentListItems);
    expect(markdownOf(result.state)).toBe('- Padre\n  1. uno\n  2. dos\n  3. tres\n  4. cuatro\n');
  });

  it('does nothing when Tab is pressed on the first list item of the document', () => {
    const state = stateFromMarkdown('1. uno\n2. dos\n', 'uno');
    const result = apply(state, indentListItems);
    expect(result.ok).toBe(false);
    expect(markdownOf(result.state)).toBe('1. uno\n2. dos\n');
  });

  it('nests a bullet under a preceding numbered item', () => {
    const result = apply(stateFromMarkdown('1. Primero\n- detalle\n', 'detalle'), indentListItems);
    expect(markdownOf(result.state)).toBe('1. Primero\n  - detalle\n');
  });

  it('steps a three-level mixed list back out with Shift+Tab one level at a time', () => {
    let state = stateFromMarkdown('- outer\n  1. numbered\n    - inner\n', 'inner');
    state = apply(state, outdentListItems).state;
    expect(markdownOf(state)).toBe('- outer\n  1. numbered\n  - inner\n');
    state = apply(state, outdentListItems).state;
    expect(markdownOf(state)).toBe('- outer\n  1. numbered\n- inner\n');
    expect(state.selection.$from.parent.textContent).toBe('inner');
  });

  it('outdents an empty nested 1. with Backspace at the start of the item', () => {
    const state = stateFromMarkdown('- Padre\n  1. \n', null, true);
    const result = apply(state, outdentOnBackspace);
    expect(result.ok).toBe(true);
    expect(markdownOf(result.state)).toBe('- Padre\n1. \n');
    expect(markdownOf(result.state)).not.toContain('  1.');
  });

  it('lifts an empty nested item on Enter', () => {
    const state = stateFromMarkdown('- Padre\n  - \n', null, true);
    let next = state;
    const ok = splitListItem(schema.nodes.listItem)(state, (tr) => {
      next = state.apply(tr);
    });
    expect(ok).toBe(true);
    expect(markdownOf(next)).toBe('- Padre\n- \n');
  });

  it('round-trips mixed nested lists without shifting or duplicating numbers', () => {
    const indented = apply(stateFromMarkdown(USER_NOTE, null), indentListItems).state;
    const markdown = markdownOf(indented);
    expect(roundTripMarkdown(markdown)).toBe(markdown);
    expect(markdown).toContain('  1. La liquidez es la "primera línea de defensa financiera"');
    expect(markdown).toContain('- Endeudamiento y estructura financiera objetivo:\n  1.');
  });

  it('keeps fold chevrons on parent items after indenting and outdenting', () => {
    const indented = markdownOf(apply(stateFromMarkdown('- Padre\n1. hijo\n', 'hijo'), indentListItems).state);
    const parentLine = indented.split('\n').findIndex((line) => line.includes('Padre'));
    expect(foldTargets(indented, [], 'all').find((target) => target.line === parentLine)?.foldable).toBe(true);
    const outdented = markdownOf(apply(stateFromMarkdown(indented, 'hijo'), outdentListItems).state);
    const afterLine = outdented.split('\n').findIndex((line) => line.includes('Padre'));
    expect(foldTargets(outdented, [], 'all').find((target) => target.line === afterLine)?.foldable).toBe(false);
  });

  it('maps an empty numbered item to its own markdown line even when headings add blank lines', () => {
    const state = stateFromMarkdown(USER_NOTE, null);
    const markdown = markdownOf(state);
    const line = markdownLineAtDocPos(state.doc, state.selection.from, markdown);
    expect(markdown.split('\n')[line]).toMatch(/^1\.\s*$/);
  });

  it('continues numbering when indenting into an existing nested ordered list', () => {
    const result = apply(stateFromMarkdown('1. uno\n  1. dos\n2. tres\n', 'tres'), indentListItems);
    expect(markdownOf(result.state)).toBe('1. uno\n  1. dos\n  2. tres\n');
  });

  it('moves a numbered item up without changing the surrounding items above the list', () => {
    const result = apply(stateFromMarkdown('# Nota\n\n1. uno\n2. dos\n3. tres\n', 'dos'), (state, dispatch) => moveListItems(state, dispatch, -1));
    expect(markdownOf(result.state)).toBe('# Nota\n\n1. dos\n2. uno\n3. tres\n');
    expect(result.state.selection.$from.parent.textContent).toBe('dos');
  });

  it('undoes a Tab indent back to the exact previous document', () => {
    const state = stateFromMarkdown(USER_NOTE, null);
    const before = markdownOf(state);
    const indented = apply(state, indentListItems).state;
    expect(markdownOf(indented)).not.toBe(before);
    let restored = indented;
    expect(undo(indented, (tr) => {
      restored = indented.apply(tr);
    })).toBe(true);
    expect(markdownOf(restored)).toBe(before);
  });
});

describe('selection safety across structural edits', () => {
  it.each(['- ', '1. ', '- [ ] '])('keeps the caret inside a lifted %s item', marker => {
    const body = marker + 'A\n' + marker + 'B\n' + marker + 'C\n';
    const state = stateFromMarkdown(body, 'B', true);
    const next = apply(state, outdentOnBackspace).state;
    expect(next.selection.empty).toBe(true);
    expect(next.selection.$from.parent.textContent).toBe('B');
    expect(next.apply(next.tr.insertText('X')).doc.textContent).toBe('AXBC');
    next.doc.check();
  });

  it('does not move the outer item when selecting backwards in a nested list', () => {
    let state = stateFromMarkdown('- A\n  - B\n  - Centro\n- D\n', 'Centro');
    const end = state.selection.from;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end, end - 3)));
    const nested = apply(state, indentListItems).state;
    expect(markdownOf(nested)).toBe('- A\n  - B\n    - Centro\n- D\n');
    expect(nested.selection.anchor - nested.selection.head).toBe(3);
    expect(nested.doc.textBetween(nested.selection.from, nested.selection.to)).toBe('tro');
    expect(apply(nested, outdentListItems).state.selection.eq(state.selection)).toBe(true);
  });

  it('preserves order when lifting the middle of a mixed list', () => {
    const state = stateFromMarkdown('- A\n  1. B\n  2. C\n  3. D\n  - E\n- F\n', 'C');
    const next = apply(state, outdentListItems).state;
    next.doc.check();
    expect(next.doc.textContent).toBe('ABCDEF');
    expect(next.selection.$from.parent.textContent).toBe('C');
    expect(next.selection.empty).toBe(true);
    expect(apply(next, undo).state.doc.eq(state.doc)).toBe(true);
  });

  it('keeps the original subtree when Enter follows a parent label', () => {
    const state = stateFromMarkdown('- A\n  - B\n- C\n', 'A');
    const next = apply(state, enterListItem).state;
    expect(markdownOf(next.apply(next.tr.insertText('X')))).toBe('- A\n  - B\n- X\n- C\n');
  });

  it('leaves an empty nested task without selecting the next item', () => {
    const state = stateFromMarkdown('- A\n  - [ ] \n- B\n', null);
    const next = apply(state, enterListItem).state;
    expect(next.selection.empty).toBe(true);
    expect(markdownOf(next.apply(next.tr.insertText('X')))).toBe('- A\n- [ ] X\n- B\n');
  });
});

describe('selection and forward deletion', () => {
  it.each([true,false])('excludes a column-zero endpoint and retains direction (%s)', backwards => {
    const body = '- A\n- B\n- C\n- D\n';
    let state = stateFromMarkdown(body,'B',true);
    const from = state.selection.from;
    const to = stateFromMarkdown(body,'D',true).selection.from;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc,backwards?to:from,backwards?from:to)));
    const nested = apply(state,indentListItems).state;
    expect(markdownOf(nested)).toBe('- A\n  - B\n  - C\n- D\n');
    expect(nested.selection.anchor > nested.selection.head).toBe(backwards);
    expect(nested.doc.textBetween(nested.selection.from,nested.selection.to)).toBe('BC');
    expect(markdownOf(apply(nested,outdentListItems).state)).toBe(body);
    const moved = apply(state,(s,d)=>moveListItems(s,d,1)).state;
    expect(markdownOf(moved)).toBe('- A\n- D\n- B\n- C\n');
    expect(moved.doc.textBetween(moved.selection.from,moved.selection.to)).toBe('BC');
  });

  it.each(['- ', '1. ', '- [ ] '])('joins adjacent %s items and keeps children and undo', marker => {
    const body = marker+'A\n'+marker+'B\n  - Hijo\n'+marker+'C\n';
    const state = stateFromMarkdown(body,'A');
    const next = apply(state,(s,d)=>joinListForward(s,d!)).state;
    expect(next.doc.textContent).toBe('ABHijoC');
    expect(next.selection.empty).toBe(true);
    expect(next.apply(next.tr.insertText('!')).doc.textContent).toBe('A!BHijoC');
    expect(apply(next,undo).state.doc.eq(state.doc)).toBe(true);
  });
});
