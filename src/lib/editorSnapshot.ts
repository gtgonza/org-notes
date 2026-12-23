import type { Node as ProseNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { encodeTopLevel, joinMarkdownBlocks, type MarkdownBlock } from './liveMarkdown';
import { parseListLine } from './lists';

// ProseMirror nodes are immutable. A document version can share all unchanged
// top-level blocks with its predecessor without retaining the edit history.
const encoded = new WeakMap<ProseNode, MarkdownBlock[]>();

const snapshots = new WeakMap<ProseNode,EditorSnapshot>();

export interface EditorSnapshot {
  offsets: number[];
  markdown: string;
  starts: number[];
  blocks: MarkdownBlock[];
  indices: number[];
}

export function editorSnapshot(doc: ProseNode): EditorSnapshot {
  const cached = snapshots.get(doc);
  if (cached) return cached;
  const blocks: MarkdownBlock[] = [];
  const indices: number[] = [];
  doc.forEach(node => {
    let chunks = encoded.get(node);
    if (!chunks) {
      chunks = encodeTopLevel(node.toJSON());
      encoded.set(node, chunks);
    }
    indices.push(blocks.length);
    blocks.push(...chunks);
  });
  const starts: number[] = [];
  const offsets:number[] = [];
  const snapshot = { markdown: joinMarkdownBlocks(blocks, starts, offsets), starts, blocks, indices, offsets };
  snapshots.set(doc,snapshot);
  return snapshot;
}

// Never search the note for matching display text. Equal labels, hard breaks,
// wikilinks and inline equations have no unique plain-text representation.
export function blockLines(doc: ProseNode, snapshot: EditorSnapshot): Map<number, number> {
  const result = new Map<number, number>();
  doc.forEach((node, pos, index) => {
    const first = snapshot.indices[index];
    const start = snapshot.starts[first];
    if (start == null) return;
    result.set(pos, start);
    if (!['bulletList', 'orderedList', 'taskList'].includes(node.type.name)) return;
    const lines = snapshot.blocks.slice(first, snapshot.indices[index + 1]).map(b => b.text).join('\n').split('\n');
    let cursor = 0;
    node.descendants((child, offset) => {
      if (child.type.name === 'listItem' || child.type.name === 'taskItem') {
        while (cursor < lines.length && !parseListLine(lines[cursor])) cursor++;
        if (cursor < lines.length) result.set(pos + 1 + offset, start + cursor++);
      }
      return !child.isTextblock;
    });
  });
  return result;
}

// Mapping existing decorations is safe for ordinary inline typing. A split,
// empty paragraph, newline, or node/attribute change needs a new line index.
export function isInlineEdit(tr: Transaction): tr is Transaction & { steps: [ReplaceStep] } {
  if (tr.steps.length !== 1) return false;
  const step = tr.steps[0];
  if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
  const start = tr.before.resolve(step.from);
  if (!start.parent.isTextblock || start.parent.type.spec.code || !start.parent.content.size ||
      !start.sameParent(tr.before.resolve(step.to))) return false;
  const next = tr.doc.resolve(step.from).parent;
  if (!next.content.size || !start.parent.sameMarkup(next)) return false;
  const plain = (node: ProseNode) => node.isText && !node.text?.includes('\n');
  let safe = true;
  step.slice.content.forEach(node => { if (!plain(node)) safe = false; });
  if (step.to > step.from) {
    start.parent.nodesBetween(start.parentOffset, start.parentOffset + step.to - step.from, node => {
      if (!plain(node)) safe = false;
    });
  }
  return safe;
}
