import type { GlobalFold, Heading } from '../types';
import { parseHeadings } from './markdown';

export function subtreeRange(headings: Heading[], headingIndex: number, lineCount: number): { start: number; end: number } {
  const heading = headings[headingIndex];
  let end = lineCount;
  for (let i = headingIndex + 1; i < headings.length; i += 1) {
    if (headings[i].level <= heading.level) {
      end = headings[i].line;
      break;
    }
  }
  return { start: heading.line, end };
}

export function hiddenLineSet(
  body: string,
  foldedLines: Iterable<number>,
  globalFold: GlobalFold,
): Set<number> {
  const lines = body.split('\n');
  const headings = parseHeadings(body);
  const hidden = new Set<number>();
  const folded = new Set(foldedLines);

  if (globalFold === 'overview') {
    const top = headings.filter((h) => h.level === 1);
    if (top.length === 0) {
      for (let i = 1; i < lines.length; i += 1) hidden.add(i);
      return hidden;
    }
    const visible = new Set(top.map((h) => h.line));
    for (let i = 0; i < lines.length; i += 1) {
      if (!visible.has(i)) hidden.add(i);
    }
    return hidden;
  }

  if (globalFold === 'contents') {
    const headingLines = new Set(headings.map((h) => h.line));
    for (let i = 0; i < lines.length; i += 1) {
      if (!headingLines.has(i)) hidden.add(i);
    }
    return hidden;
  }

  headings.forEach((heading, index) => {
    if (!folded.has(heading.line)) return;
    const { start, end } = subtreeRange(headings, index, lines.length);
    for (let line = start + 1; line < end; line += 1) hidden.add(line);
  });

  return hidden;
}

export function toggleFoldedLine(folded: number[], line: number): number[] {
  return folded.includes(line) ? folded.filter((n) => n !== line) : [...folded, line].sort((a, b) => a - b);
}

export function nextGlobalFold(current: GlobalFold): GlobalFold {
  if (current === 'all') return 'overview';
  if (current === 'overview') return 'contents';
  return 'all';
}

export function globalFoldLabel(level: GlobalFold): string {
  if (level === 'overview') return 'Solo títulos';
  if (level === 'contents') return 'Títulos y secciones';
  return 'Todo visible';
}

export function foldStatusLabel(level: GlobalFold, foldedCount: number): string {
  if (level === 'all' && foldedCount > 0) return 'Parcial';
  if (level === 'all') return 'Todo visible';
  return globalFoldLabel(level);
}

export function isHeadingFolded(
  heading: Heading,
  foldedLines: Iterable<number>,
  globalFold: GlobalFold,
): boolean {
  if (globalFold === 'overview') return heading.level === 1;
  if (globalFold === 'contents') return true;
  return new Set(foldedLines).has(heading.line);
}
