import type { Note, TodoItem, TodoState } from '../types';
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
          line: index,
          text: heading.text,
          kind: 'heading',
          done: heading.todo === 'DONE',
        });
        return;
      }
      const check = parseChecklistLine(line);
      if (check) {
        items.push({
          noteId: note.id,
          noteTitle: note.title,
          line: index,
          text: check.text,
          kind: 'check',
          done: check.done,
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
