import type { Note, TodoBucket, TodoItem, TodoState } from '../types';
import { applyDueDate, endOfWeekSunday, parseDueDate, stripDueDate, todayIso } from './dates';
import { parseHeadingLine, parseHeadings } from './markdown';

const CHECK_RE = /^(\s*[-*+]\s+)\[([ xX])\]\s+(.*)$/;

export function parseChecklistLine(line: string): { done: boolean; text: string; prefix: string } | null {
  const match = line.match(CHECK_RE);
  if (!match) return null;
  return {
    prefix: match[1],
    done: match[2].toLowerCase() === 'x',
    text: match[3],
  };
}

export function collectTodos(notes: Note[]): TodoItem[] {
  const items: TodoItem[] = [];
  for (const note of notes) {
    if (note.deleted) continue;
    const lines = note.body.split('\n');
    let inFence = false;
    lines.forEach((line, index) => {
      if (/^(`{3,}|~{3,})/.test(line)) {
        inFence = !inFence;
        return;
      }
      if (inFence) return;
      const heading = parseHeadingLine(line);
      if (heading?.todo) {
        items.push({
          noteId: note.id,
          noteTitle: note.title,
          folder: note.folder,
          line: index,
          text: heading.text,
          title: stripDueDate(heading.text),
          kind: 'heading',
          done: heading.todo === 'DONE',
          due: parseDueDate(heading.text),
        });
        return;
      }
      const check = parseChecklistLine(line);
      if (check) {
        items.push({
          noteId: note.id,
          noteTitle: note.title,
          folder: note.folder,
          line: index,
          text: check.text,
          title: stripDueDate(check.text),
          kind: 'check',
          done: check.done,
          due: parseDueDate(check.text),
        });
      }
    });
  }
  return items;
}

export function openTodos(notes: Note[]): TodoItem[] {
  return collectTodos(notes).filter((item) => !item.done);
}

export function toggleTodoOnLine(body: string, lineIndex: number): string {
  const lines = body.split('\n');
  const line = lines[lineIndex];
  if (line == null) return body;

  const heading = parseHeadingLine(line);
  if (heading) {
    const nextState: TodoState = heading.todo === 'TODO' ? 'DONE' : 'TODO';
    const hashes = '#'.repeat(heading.level);
    lines[lineIndex] = `${hashes} ${nextState} ${heading.text}`.trimEnd();
    return lines.join('\n');
  }

  const check = parseChecklistLine(line);
  if (check) {
    const mark = check.done ? ' ' : 'x';
    lines[lineIndex] = `${check.prefix}[${mark}] ${check.text}`;
    return lines.join('\n');
  }

  return body;
}

export function cycleHeadingTodo(body: string, lineIndex: number): string {
  const lines = body.split('\n');
  const heading = parseHeadingLine(lines[lineIndex] ?? '');
  if (!heading) return toggleTodoOnLine(body, lineIndex);
  const hashes = '#'.repeat(heading.level);
  if (!heading.todo) lines[lineIndex] = `${hashes} TODO ${heading.text}`;
  else if (heading.todo === 'TODO') lines[lineIndex] = `${hashes} DONE ${heading.text}`;
  else lines[lineIndex] = `${hashes} ${heading.text}`;
  return lines.join('\n');
}

export function headingHasOpenTodo(body: string): boolean {
  return parseHeadings(body).some((h) => h.todo === 'TODO');
}

export function setDueDateOnLine(body: string, lineIndex: number, iso: string | null): string {
  const lines = body.split('\n');
  const line = lines[lineIndex];
  if (line == null) return body;

  const heading = parseHeadingLine(line);
  if (heading?.todo) {
    const hashes = '#'.repeat(heading.level);
    lines[lineIndex] = `${hashes} ${heading.todo} ${applyDueDate(heading.text, iso)}`.trimEnd();
    return lines.join('\n');
  }

  const check = parseChecklistLine(line);
  if (check) {
    lines[lineIndex] = `${check.prefix}[${check.done ? 'x' : ' '}] ${applyDueDate(check.text, iso)}`;
    return lines.join('\n');
  }

  return body;
}

export function todoBucket(due: string | null, today = todayIso()): TodoBucket {
  if (!due) return 'undated';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due <= endOfWeekSunday(today)) return 'week';
  return 'later';
}

export const TODO_BUCKETS: { id: TodoBucket; label: string }[] = [
  { id: 'overdue', label: 'Atrasados' },
  { id: 'today', label: 'Hoy' },
  { id: 'week', label: 'Esta semana' },
  { id: 'later', label: 'Próximos' },
  { id: 'undated', label: 'Sin fecha' },
];

export function groupTodos(items: TodoItem[], today = todayIso()): Record<TodoBucket, TodoItem[]> {
  const groups: Record<TodoBucket, TodoItem[]> = {
    overdue: [],
    today: [],
    week: [],
    later: [],
    undated: [],
  };
  const sorted = items.slice().sort((a, b) => {
    if (a.due && b.due && a.due !== b.due) return a.due.localeCompare(b.due);
    if (a.due && !b.due) return -1;
    if (!a.due && b.due) return 1;
    return a.noteTitle.localeCompare(b.noteTitle, 'es') || a.line - b.line;
  });
  for (const item of sorted) groups[todoBucket(item.due, today)].push(item);
  return groups;
}

export function filterTodos(
  items: TodoItem[],
  options: { folder?: string | null; showDone?: boolean } = {},
): TodoItem[] {
  return items.filter((item) => {
    if (!options.showDone && item.done) return false;
    if (options.folder == null || options.folder === '*') return true;
    return item.folder === options.folder;
  });
}
