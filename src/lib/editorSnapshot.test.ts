import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { schema } from './editorTestSchema';
import { blockLines, editorSnapshot, isInlineEdit } from './editorSnapshot';
import { externalBodyTransaction } from './editorSync';
import { docToMarkdown, markdownToDoc } from './liveMarkdown';
import { indentListItems, outdentListItems, moveListItems } from './liveLists';

const doc = (md: string) => schema.nodeFromJSON(markdownToDoc(md));
const initial = '# Cabecera\n\nTexto\n\n- Padre $x$\n  1. Igual\n  2. Igual\n- Final\n\nDestino';

describe('live document projections', () => {
  it('reuses untouched blocks and separates structural changes from typing', () => {
    const state = EditorState.create({ doc: doc(initial) });
    const first = editorSnapshot(state.doc);
    const tr = state.tr.insertText('a', 2);
    const next = editorSnapshot(tr.doc);
    expect(isInlineEdit(tr)).toBe(true);
    expect(next.blocks[0]).not.toBe(first.blocks[0]);
    expect(next.blocks[1]).toBe(first.blocks[1]);
    expect(next.blocks[2]).toBe(first.blocks[2]);
    expect(next.markdown).toBe(docToMarkdown(tr.doc.toJSON()));
    expect(isInlineEdit(state.tr.split(2))).toBe(false);
    expect(isInlineEdit(state.tr.insert(2, schema.nodes.hardBreak.create()))).toBe(false);
    expect(isInlineEdit(state.tr.delete(1, 9))).toBe(false);
  });

  it('indexes repeated and formatted items after code and equations', () => {
    const tree = doc('$$\nx\ny\n$$\n\n' + initial);
    const snap = editorSnapshot(tree);
    const lines = blockLines(tree, snap);
    const items: number[] = [];
    tree.descendants((n, p) => {
      if (n.type.name === 'listItem') items.push(lines.get(p)!);
    });
    expect(items).toEqual([9,10,11,12]);
    expect(snap.markdown.split('\n')[items[0]]).toBe('- Padre $x$');
  });

  it('matches full serialization through 1000 deterministic edits and list operations', () => {
    let state = EditorState.create({doc: doc(initial)});
    let seed = 17;
    for (let i = 0; i < 1000; i++) {
      const positions: number[] = [];
      state.doc.descendants((n, pos) => {
        if (n.type.name === 'paragraph') positions.push(pos + 1 + n.content.size);
      });
      seed = (seed * 16807) % 2147483647;
      const pos = positions[seed % positions.length];
      state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));
      const dispatch = (tr: typeof state.tr) => { state = state.apply(tr); };
      switch (seed % 8) {
        case 0: indentListItems(state, dispatch); break;
        case 1: if (state.selection.$from.depth > 3) outdentListItems(state, dispatch); break;
        case 2: moveListItems(state, dispatch, i % 2 ? 1 : -1); break;
        case 3: if (state.selection.$from.parentOffset) dispatch(state.tr.delete(pos - 1, pos)); break;
        default: dispatch(state.tr.insertText(i % 2 ? 'ñ' : 'a'));
      }
      state.doc.check();
      expect(state.selection.empty).toBe(true);
      expect(editorSnapshot(state.doc).markdown).toBe(docToMarkdown(state.doc.toJSON()));
    }
  });
});

describe('external edits', () => {
  it('maps a reversed selection over inserted paragraphs', () => {
    const tree = doc('Inicio\n\nDestino');
    const end = tree.content.size - 1;
    const state = EditorState.create({doc: tree, selection: TextSelection.create(tree, end, end-7)});
    const tr = externalBodyTransaction(state, doc('Inicio\n\nNuevo\n\nDestino'))!;
    expect(tr.selection.anchor - tr.selection.head).toBe(7);
    expect(tr.doc.textBetween(tr.selection.from, tr.selection.to)).toBe('Destino');
    expect(tr.getMeta('preventUpdate')).toBe(true);
    expect(externalBodyTransaction(state, tree)).toBeNull();
  });

  it.each(['aaaa', 'aa', '', '# A\n\n- B', '$$a$$', '1. uno\n  - dos', '[[Nota]]'])('handles %s', body => {
    const state = EditorState.create({doc: doc('aaa')});
    const next = doc(body);
    const tr = externalBodyTransaction(state, next)!;
    expect(tr.doc.eq(next)).toBe(true);
    expect(tr.selection.empty || tr.selection.$from.parent.type.name === 'doc').toBe(true);
  });
});

it('round-trips equations between letters, numbers and adjacent atoms', () => {
  const p = schema.nodes.paragraph.create(null, [schema.text('A'), schema.nodes.inlineMath.create({latex:'x'}),
    schema.nodes.inlineMath.create({latex:'y'}), schema.text('4')]);
  const tree = schema.nodes.doc.create(null, p);
  expect(doc(editorSnapshot(tree).markdown).eq(tree)).toBe(true);
  doc('Antes $$a$$ después').check();
});
