import type { Node as ProseNode, NodeType, ResolvedPos, Schema } from '@tiptap/pm/model';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

const LIST_NAMES = new Set(['bulletList', 'orderedList', 'taskList']);
const ITEM_NAMES = new Set(['listItem', 'taskItem']);

export interface ListItemRef {
  pos: number;
  node: ProseNode;
}

export function isListNode(node: ProseNode | null | undefined): boolean {
  return Boolean(node && LIST_NAMES.has(node.type.name));
}

export function isListItemNode(node: ProseNode | null | undefined): boolean {
  return Boolean(node && ITEM_NAMES.has(node.type.name));
}

export function selectionInListItem(state: EditorState): boolean {
  return innermostListItem(state.selection.$from) != null;
}

export function innermostListItem($pos: ResolvedPos): ListItemRef | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (isListItemNode(node)) return { pos: $pos.before(depth), node };
  }
  return null;
}

export function selectedListItems(state: EditorState): ListItemRef[] {
  const { from, to, empty, $from } = state.selection;
  if (empty) {
    const item = innermostListItem($from);
    return item ? [item] : [];
  }

  const found: ListItemRef[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!isListItemNode(node)) return undefined;
    const end = pos + node.nodeSize;
    if (end > from && pos < to) found.push({ pos, node });
    return false;
  });

  return found.filter(
    (item) => !found.some((other) => other.pos !== item.pos && item.pos > other.pos && item.pos < other.pos + other.node.nodeSize),
  );
}

export function indentListItems(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const groups = consecutiveItemGroups(state.doc, selectedListItems(state));
  if (!groups.length) return false;

  const jobs = groups
    .map((group) => ({ group, target: sinkTarget(state.doc, group[0].pos) }))
    .filter((job): job is { group: ListItemRef[]; target: ListItemRef } => Boolean(job.target));
  if (!jobs.length) return false;
  if (!dispatch) return true;

  let tr = state.tr;
  for (let i = jobs.length - 1; i >= 0; i -= 1) {
    tr = sinkGroup(tr, jobs[i].group, jobs[i].target);
  }
  dispatch(closeHistory(tr).setSelection(restoreMovedSelection(state, tr, jobs)).scrollIntoView());
  return true;
}

export function outdentListItems(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const groups = consecutiveItemGroups(state.doc, selectedListItems(state));
  if (!groups.length) return false;
  if (!dispatch) return true;

  let tr = state.tr;
  const from = state.selection.from;
  const to = state.selection.to;
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    tr = liftGroup(tr, groups[i]);
  }
  dispatch(closeHistory(tr).setSelection(restoreSelection(tr, from, to)).scrollIntoView());
  return true;
}

export function outdentOnBackspace(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (!state.selection.empty) return false;
  const { $from } = state.selection;
  if ($from.parentOffset !== 0 || !$from.parent.isTextblock) return false;
  const item = innermostListItem($from);
  if (!item) return false;
  const itemDepth = $from.depth - 1;
  if (itemDepth < 1 || $from.node(itemDepth) !== item.node || $from.index(itemDepth) !== 0) return false;
  return outdentListItems(state, dispatch);
}

export function moveListItems(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  direction: -1 | 1,
): boolean {
  const groups = consecutiveItemGroups(state.doc, selectedListItems(state));
  if (groups.length !== 1) return false;
  const group = groups[0];
  const $first = state.doc.resolve(group[0].pos);
  const list = $first.parent;
  if (!isListNode(list)) return false;
  const startIndex = $first.index();
  const endIndex = startIndex + group.length;
  if (direction === -1 && startIndex === 0) return false;
  if (direction === 1 && endIndex >= list.childCount) return false;
  if (!dispatch) return true;

  const children: ProseNode[] = [];
  list.forEach((child) => children.push(child));
  if (direction === -1) {
    const previous = children[startIndex - 1];
    children.splice(startIndex - 1, group.length + 1, ...group.map((item) => item.node), previous);
  } else {
    const next = children[endIndex];
    children.splice(startIndex, group.length + 1, next, ...group.map((item) => item.node));
  }

  const listPos = $first.before();
  const nextList = list.type.create(list.attrs, children);
  let tr = state.tr.replaceWith(listPos, listPos + list.nodeSize, nextList);
  const newIndex = direction === -1 ? startIndex - 1 : startIndex + 1;
  let newFirst = listPos + 1;
  for (let i = 0; i < newIndex; i += 1) newFirst += children[i].nodeSize;
  const offset = state.selection.from - group[0].pos;
  const head = state.selection.to - group[0].pos;
  tr = closeHistory(tr).setSelection(selectionNear(tr, newFirst + offset, newFirst + head)).scrollIntoView();
  dispatch(tr);
  return true;
}

function consecutiveItemGroups(doc: ProseNode, items: ListItemRef[]): ListItemRef[][] {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.pos - b.pos);
  const groups: ListItemRef[][] = [];
  for (const item of sorted) {
    const current = groups[groups.length - 1];
    if (!current) {
      groups.push([item]);
      continue;
    }
    const prev = current[current.length - 1];
    const $prev = doc.resolve(prev.pos);
    const $item = doc.resolve(item.pos);
    const sameList = $prev.depth === $item.depth && $prev.before() === $item.before() && $item.index() === $prev.index() + 1;
    if (sameList) current.push(item);
    else groups.push([item]);
  }
  return groups;
}

function sinkTarget(doc: ProseNode, itemPos: number): ListItemRef | null {
  const $item = doc.resolve(itemPos);
  const item = $item.nodeAfter;
  if (!item || !isListItemNode(item) || !isListNode($item.parent)) return null;
  if ($item.index() > 0) {
    const prev = $item.parent.child($item.index() - 1);
    return { pos: itemPos - prev.nodeSize, node: prev };
  }

  const listPos = $item.before();
  const $list = doc.resolve(listPos);
  if ($list.index() === 0) return null;
  const before = $list.parent.child($list.index() - 1);
  if (!isListNode(before) || before.childCount === 0) return null;
  let lastPos = listPos - before.nodeSize + 1;
  for (let i = 0; i < before.childCount - 1; i += 1) lastPos += before.child(i).nodeSize;
  return { pos: lastPos, node: before.child(before.childCount - 1) };
}

function sinkGroup(tr: Transaction, group: ListItemRef[], target: ListItemRef): Transaction {
  const first = group[0];
  const last = group[group.length - 1];
  const from = tr.mapping.map(first.pos);
  const to = tr.mapping.map(last.pos + last.node.nodeSize);
  const $from = tr.doc.resolve(from);
  const sourceList = $from.parent;
  if (!isListNode(sourceList)) return tr;

  const moving = group.map((item) => tr.doc.nodeAt(tr.mapping.map(item.pos))).filter((node): node is ProseNode => Boolean(node));
  if (moving.length !== group.length) return tr;

  const nestedType = listTypeForItems(tr.doc.type.schema, sourceList, moving[0]);
  if (!nestedType) return tr;

  const targetPos = tr.mapping.map(target.pos);
  const removesWholeList = $from.index() === 0 && group.length === sourceList.childCount;
  if (removesWholeList) {
    const listPos = $from.before();
    tr = tr.delete(listPos, listPos + sourceList.nodeSize);
  } else {
    tr = tr.delete(from, to);
  }

  const mappedTarget = tr.mapping.map(targetPos);
  const targetNode = tr.doc.nodeAt(mappedTarget);
  if (!targetNode || !isListItemNode(targetNode)) return tr;

  const lastChild = targetNode.lastChild;
  if (lastChild && lastChild.type === nestedType) {
    const insertAt = mappedTarget + targetNode.nodeSize - 2;
    return tr.insert(insertAt, Fragment.from(moving));
  }

  const attrs = nestedType.name === 'orderedList' ? { ...(sourceList.attrs ?? {}), start: 1 } : undefined;
  const nested = nestedType.create(attrs ?? null, moving);
  return tr.insert(mappedTarget + targetNode.nodeSize - 1, nested);
}

function listTypeForItems(schema: Schema, sourceList: ProseNode, item: ProseNode): NodeType | null {
  if (item.type.name === 'taskItem') return schema.nodes.taskList ?? null;
  if (sourceList.type.name === 'orderedList') return schema.nodes.orderedList ?? null;
  if (sourceList.type.name === 'taskList') return schema.nodes.taskList ?? null;
  return schema.nodes.bulletList ?? sourceList.type;
}

function liftGroup(tr: Transaction, group: ListItemRef[]): Transaction {
  const first = group[0];
  const last = group[group.length - 1];
  const from = tr.mapping.map(first.pos);
  const $from = tr.doc.resolve(from);
  const list = $from.parent;
  if (!isListNode(list)) return tr;

  const moving = group
    .map((item) => tr.doc.nodeAt(tr.mapping.map(item.pos)))
    .filter((node): node is ProseNode => Boolean(node));
  if (moving.length !== group.length) return tr;

  const listDepth = $from.depth;
  const parentItemDepth = listDepth - 1;
  const to = tr.mapping.map(last.pos + last.node.nodeSize);
  if (parentItemDepth < 1 || !isListItemNode($from.node(parentItemDepth))) {
    return liftOutOfTopLevelList(tr, $from, moving, from, to);
  }

  const parentItemPos = $from.before(parentItemDepth);
  const parentItem = $from.node(parentItemDepth);
  const outerDepth = parentItemDepth - 1;
  const outer = outerDepth >= 0 ? $from.node(outerDepth) : null;
  const sameOuterList = Boolean(outer && isListNode(outer) && outer.type === list.type);

  const removesWholeList = $from.index() === 0 && group.length === list.childCount;
  if (removesWholeList) {
    const listPos = $from.before();
    tr = tr.delete(listPos, listPos + list.nodeSize);
  } else {
    tr = tr.delete(from, to);
  }

  const mappedParent = tr.mapping.map(parentItemPos);
  if (sameOuterList) {
    const insertAt = mappedParent + (tr.doc.nodeAt(mappedParent)?.nodeSize ?? parentItem.nodeSize);
    return tr.insert(insertAt, Fragment.from(moving));
  }

  const attrs = list.type.name === 'orderedList' ? { ...(list.attrs ?? {}), start: 1 } : list.attrs;
  const liftedList = list.type.create(attrs ?? null, moving);
  const mappedParentNode = tr.doc.nodeAt(mappedParent);
  if (!mappedParentNode) return tr;
  const afterParent = mappedParent + mappedParentNode.nodeSize;

  if (outer && isListNode(outer)) {
    const outerPos = tr.doc.resolve(mappedParent).before(outerDepth);
    const outerNode = tr.doc.nodeAt(outerPos);
    if (!outerNode) return tr.insert(afterParent, liftedList);
    const parentIndex = tr.doc.resolve(mappedParent).index(outerDepth);
    if (parentIndex === outerNode.childCount - 1) {
      return tr.insert(outerPos + outerNode.nodeSize, liftedList);
    }
    const beforeItems: ProseNode[] = [];
    const afterItems: ProseNode[] = [];
    outerNode.forEach((child, _offset, index) => {
      if (index <= parentIndex) beforeItems.push(child);
      else afterItems.push(child);
    });
    const left = outerNode.type.create(outerNode.attrs, beforeItems);
    const right = outerNode.type.create(outerNode.attrs, afterItems);
    return tr.replaceWith(outerPos, outerPos + outerNode.nodeSize, Fragment.from([left, liftedList, right]));
  }

  return tr.insert(afterParent, liftedList);
}

function liftOutOfTopLevelList(
  tr: Transaction,
  $from: ResolvedPos,
  moving: ProseNode[],
  from: number,
  to: number,
): Transaction {
  const list = $from.parent;
  const listPos = $from.before();
  const startIndex = $from.index();
  const endIndex = startIndex + moving.length;
  const beforeItems: ProseNode[] = [];
  const afterItems: ProseNode[] = [];
  list.forEach((child, _offset, index) => {
    if (index < startIndex) beforeItems.push(child);
    if (index >= endIndex) afterItems.push(child);
  });
  const lifted = Fragment.from(moving.flatMap((item) => {
    const blocks: ProseNode[] = [];
    item.forEach((child) => blocks.push(child));
    return blocks.length ? blocks : [item.type.schema.nodes.paragraph.create()];
  }));
  const replacement: ProseNode[] = [];
  if (beforeItems.length) replacement.push(list.type.create(list.attrs, beforeItems));
  lifted.forEach((node) => replacement.push(node));
  if (afterItems.length) replacement.push(list.type.create(list.attrs, afterItems));
  void from;
  void to;
  return tr.replaceWith(listPos, listPos + list.nodeSize, Fragment.from(replacement));
}

function restoreMovedSelection(
  state: EditorState,
  tr: Transaction,
  jobs: Array<{ group: ListItemRef[]; target: ListItemRef }>,
): TextSelection {
  const item = innermostListItem(state.selection.$from);
  const endItem = innermostListItem(state.selection.$to);
  if (!item) return restoreSelection(tr, state.selection.from, state.selection.to);
  const job = jobs.find((entry) => entry.group.some((candidate) => candidate.pos === item.pos));
  if (!job) return restoreSelection(tr, state.selection.from, state.selection.to);

  const startPos = movedItemPos(tr, job, item.pos);
  if (startPos < 0) return restoreSelection(tr, state.selection.from, state.selection.to);
  const endPos = endItem ? movedItemPos(tr, job, endItem.pos) : startPos;
  const from = startPos + (state.selection.from - item.pos);
  const to = (endPos >= 0 ? endPos : startPos) + (state.selection.to - (endItem?.pos ?? item.pos));
  return selectionNear(tr, from, to);
}

function movedItemPos(
  tr: Transaction,
  job: { group: ListItemRef[]; target: ListItemRef },
  itemPos: number,
): number {
  const mappedTarget = tr.mapping.map(job.target.pos);
  const targetNode = tr.doc.nodeAt(mappedTarget);
  if (!targetNode) return -1;
  let nestedList: ProseNode | null = null;
  let nestedPos = -1;
  targetNode.forEach((child, offset) => {
    if (isListNode(child)) {
      nestedList = child;
      nestedPos = mappedTarget + 1 + offset;
    }
  });
  const list = nestedList as ProseNode | null;
  if (!list || nestedPos < 0) return -1;
  const groupIndex = job.group.findIndex((candidate) => candidate.pos === itemPos);
  if (groupIndex < 0) return -1;
  const startIndex = list.childCount - job.group.length;
  let pos = nestedPos + 1;
  for (let i = 0; i < startIndex + groupIndex; i += 1) pos += list.child(i).nodeSize;
  return pos;
}

function restoreSelection(tr: Transaction, from: number, to: number): TextSelection {
  return selectionNear(tr, tr.mapping.map(from, 1), tr.mapping.map(to, -1));
}

function selectionNear(tr: Transaction, from: number, to: number): TextSelection {
  const max = tr.doc.content.size;
  const safeFrom = Math.max(1, Math.min(from, max));
  const safeTo = Math.max(1, Math.min(to, max));
  const start = TextSelection.near(tr.doc.resolve(safeFrom), 1);
  if (safeFrom === safeTo) return start as TextSelection;
  const end = TextSelection.near(tr.doc.resolve(safeTo), -1);
  return TextSelection.create(tr.doc, Math.min(start.from, end.from), Math.max(start.from, end.from));
}
