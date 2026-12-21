import { dateQueryAt, insertDueDateAt } from './dates';
import { backspaceListItem, continueListOnEnter, indentListLine, isListLine } from './lists';
import { toggleTodoOnLine } from './todos';
import { insertWikilink, wikilinkQueryAt } from './wikilinks';

export interface LineLocation {
  index: number;
  start: number;
  end: number;
  line: string;
}

export interface EditorEdit {
  body: string;
  start: number;
  end: number;
}

function clampOffset(body: string, offset: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.max(0, Math.min(Math.trunc(offset), body.length));
}

export function lineIndexAtOffset(body: string, offset: number): number {
  const clamped = clampOffset(body, offset);
  let index = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (body.charCodeAt(i) === 10) index += 1;
  }
  return index;
}

export function lineAtOffset(body: string, offset: number): LineLocation {
  const clamped = clampOffset(body, offset);
  const index = lineIndexAtOffset(body, clamped);
  const start = clamped === 0 ? 0 : body.lastIndexOf('\n', clamped - 1) + 1;
  const newline = body.indexOf('\n', start);
  const end = newline === -1 ? body.length : newline;
  return { index, start, end, line: body.slice(start, end) };
}

export function offsetForLine(body: string, lineIndex: number): number {
  if (lineIndex <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < body.length; i += 1) {
    if (body.charCodeAt(i) === 10) {
      seen += 1;
      if (seen === lineIndex) return i + 1;
    }
  }
  return body.length;
}

function selectedLineRange(body: string, selectionStart: number, selectionEnd: number): { first: number; last: number } {
  const from = Math.min(selectionStart, selectionEnd);
  const to = Math.max(selectionStart, selectionEnd);
  const first = lineIndexAtOffset(body, from);
  let last = lineIndexAtOffset(body, to);
  if (to > from) {
    const endLoc = lineAtOffset(body, to);
    if (endLoc.start === to && last > first) last -= 1;
  }
  return { first, last };
}

function mapIndentedOffset(
  body: string,
  offset: number,
  deltas: number[],
): number {
  const loc = lineAtOffset(body, offset);
  let mapped = offset;
  for (let i = 0; i < loc.index; i += 1) mapped += deltas[i] ?? 0;
  const col = offset - loc.start;
  const lineDelta = deltas[loc.index] ?? 0;
  if (lineDelta > 0) mapped += lineDelta;
  else if (lineDelta < 0) mapped += Math.max(lineDelta, -col);
  return Math.max(0, mapped);
}

export function continueListInDocument(
  body: string,
  selectionStart: number,
  selectionEnd: number,
): EditorEdit | null {
  if (selectionStart !== selectionEnd) return null;
  const loc = lineAtOffset(body, selectionStart);
  const continued = continueListOnEnter(loc.line, selectionStart - loc.start);
  if (!continued) return null;
  if (continued.exitList || continued.replaceOnly) {
    const next = `${body.slice(0, loc.start)}${continued.current}${body.slice(loc.end)}`;
    const cursor = loc.start + continued.cursor;
    return { body: next, start: cursor, end: cursor };
  }
  const replacement = `${continued.current}\n${continued.next}`;
  const next = `${body.slice(0, loc.start)}${replacement}${body.slice(loc.end)}`;
  const cursor = loc.start + continued.current.length + 1 + continued.cursor;
  return { body: next, start: cursor, end: cursor };
}

export function backspaceListInDocument(
  body: string,
  selectionStart: number,
  selectionEnd: number,
): EditorEdit | null {
  if (selectionStart !== selectionEnd) return null;
  const loc = lineAtOffset(body, selectionStart);
  const edited = backspaceListItem(loc.line, selectionStart - loc.start);
  if (!edited) return null;
  const next = `${body.slice(0, loc.start)}${edited.line}${body.slice(loc.end)}`;
  const cursor = loc.start + edited.cursor;
  return { body: next, start: cursor, end: cursor };
}

export function indentListsInDocument(
  body: string,
  selectionStart: number,
  selectionEnd: number,
  direction: 1 | -1,
): EditorEdit | null {
  const lines = body.split('\n');
  const { first, last } = selectedLineRange(body, selectionStart, selectionEnd);
  const targets: number[] = [];
  for (let i = first; i <= last; i += 1) {
    if (isListLine(lines[i] ?? '')) targets.push(i);
  }
  if (!targets.length) return null;

  const nextLines = [...lines];
  const deltas = new Array<number>(lines.length).fill(0);
  for (const index of targets) {
    const before = nextLines[index] ?? '';
    const after = indentListLine(before, direction);
    nextLines[index] = after;
    deltas[index] = after.length - before.length;
  }
  if (deltas.every((delta) => delta === 0)) return null;

  return {
    body: nextLines.join('\n'),
    start: mapIndentedOffset(body, selectionStart, deltas),
    end: mapIndentedOffset(body, selectionEnd, deltas),
  };
}

export function applyWikilinkAtCursor(
  body: string,
  cursor: number,
  title: string,
): { text: string; cursor: number } | null {
  const query = wikilinkQueryAt(body, cursor);
  if (!query) return null;
  return insertWikilink(body, query.start, cursor, title);
}

export function applyDueDateAtCursor(
  body: string,
  cursor: number,
  iso: string,
): { text: string; cursor: number } | null {
  const query = dateQueryAt(body, cursor);
  if (!query) return null;
  return insertDueDateAt(body, query.start, cursor, iso);
}

export function toggleTodoAtOffset(body: string, offset: number): EditorEdit {
  const loc = lineAtOffset(body, offset);
  const nextBody = toggleTodoOnLine(body, loc.index);
  if (nextBody === body) {
    const cursor = clampOffset(body, offset);
    return { body, start: cursor, end: cursor };
  }
  const nextLoc = lineAtOffset(nextBody, loc.start);
  const delta = nextLoc.line.length - loc.line.length;
  const col = clampOffset(body, offset) - loc.start;
  let prefix = 0;
  const limit = Math.min(loc.line.length, nextLoc.line.length);
  while (prefix < limit && loc.line[prefix] === nextLoc.line[prefix]) prefix += 1;
  const nextCol = col <= prefix ? col : Math.max(0, col + delta);
  const cursor = Math.min(nextLoc.start + nextCol, nextBody.length);
  return { body: nextBody, start: cursor, end: cursor };
}
