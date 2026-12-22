import { indentWidth, parseListLine } from './lists';
import { parseHeadingLine } from './markdown';

export function indentListRange(markdown: string, startLine: number, endLine: number, direction: 1 | -1): string | null {
  const lines = markdown.split('\n');
  if (!lines.length) return null;
  const start = clamp(startLine, 0, lines.length - 1);
  const end = clamp(Math.max(startLine, endLine), 0, lines.length - 1);
  const range = expandToListBlock(lines, start, end);
  if (!range) return null;

  const next = lines.slice();
  let changed = false;
  for (let i = range.start; i <= range.end; i += 1) {
    const line = next[i] ?? '';
    if (!line.trim()) continue;
    if (!parseListLine(line) && leadingIndent(line) === 0) continue;
    const updated = direction === 1 ? indentLine(line) : outdentLine(line);
    if (updated !== line) {
      next[i] = updated;
      changed = true;
    }
  }
  return changed ? next.join('\n') : null;
}

export function moveListRange(markdown: string, startLine: number, endLine: number, direction: -1 | 1): string | null {
  const lines = markdown.split('\n');
  const start = clamp(startLine, 0, lines.length - 1);
  const end = clamp(Math.max(startLine, endLine), 0, lines.length - 1);
  const block = expandMovableBlock(lines, start, end);
  if (!block) return null;

  if (direction === -1) {
    const prev = previousMovableBlock(lines, block.start);
    if (!prev) return null;
    const moved = [...lines.slice(prev.start, prev.end + 1)];
    const current = [...lines.slice(block.start, block.end + 1)];
    const next = [...lines.slice(0, prev.start), ...current, ...moved, ...lines.slice(block.end + 1)];
    return renumberOrderedLists(next).join('\n');
  }

  const following = nextMovableBlock(lines, block.end);
  if (!following) return null;
  const current = [...lines.slice(block.start, block.end + 1)];
  const moved = [...lines.slice(following.start, following.end + 1)];
  const next = [...lines.slice(0, block.start), ...moved, ...current, ...lines.slice(following.end + 1)];
  return renumberOrderedLists(next).join('\n');
}

function renumberOrderedLists(lines: string[]): string[] {
  const counters = new Map<number, number>();
  return lines.map((line) => {
    const parsed = parseListLine(line);
    if (!parsed || parsed.kind !== 'numbered') {
      if (!line.trim() || (parsed && parsed.kind !== 'numbered')) {
        if (parsed) counters.delete(indentWidth(parsed.indent));
      }
      return line;
    }
    const indent = indentWidth(parsed.indent);
    for (const key of [...counters.keys()]) {
      if (key > indent) counters.delete(key);
    }
    const next = (counters.get(indent) ?? 0) + 1;
    counters.set(indent, next);
    return `${parsed.indent}${next}. ${parsed.content}`;
  });
}

export function selectedListLineRange(markdown: string, snippets: string[]): { start: number; end: number } | null {
  const lines = markdown.split('\n');
  const needles = snippets.map((snippet) => snippet.trim()).filter(Boolean);
  if (!needles.length) return null;
  let start = -1;
  let end = -1;
  let cursor = 0;
  for (const needle of needles) {
    const index = lines.findIndex((line, lineIndex) => lineIndex >= cursor && line.includes(needle));
    if (index < 0) continue;
    if (start < 0) start = index;
    end = index;
    cursor = index + 1;
  }
  if (start < 0) return null;
  return { start, end };
}

function expandToListBlock(lines: string[], start: number, end: number): { start: number; end: number } | null {
  let from = start;
  let to = end;
  while (from > 0 && !parseListLine(lines[from] ?? '') && leadingIndent(lines[from] ?? '') > 0) from -= 1;
  if (!parseListLine(lines[from] ?? '') && !rangeHasList(lines, start, end)) return null;
  const lastParsed = parseListLine(lines[to] ?? '');
  const base = lastParsed ? indentWidth(lastParsed.indent) : leadingIndent(lines[to] ?? '');
  for (let i = to + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (!line.trim()) break;
    if (parseHeadingLine(line)) break;
    const parsed = parseListLine(line);
    if (parsed && indentWidth(parsed.indent) <= base && i > end) break;
    if (!parsed && leadingIndent(line) <= base) break;
    to = i;
  }
  return { start: from, end: to };
}

function expandMovableBlock(lines: string[], start: number, end: number): { start: number; end: number } | null {
  if (rangeHasList(lines, start, end) || parseListLine(lines[start] ?? '')) {
    return expandToListBlock(lines, start, end);
  }
  return { start, end };
}

function previousMovableBlock(lines: string[], start: number): { start: number; end: number } | null {
  let index = start - 1;
  while (index >= 0 && !(lines[index] ?? '').trim()) index -= 1;
  if (index < 0) return null;
  if (parseListLine(lines[index] ?? '')) {
    const parsed = parseListLine(lines[index] ?? '');
    const indent = indentWidth(parsed?.indent ?? '');
    let from = index;
    while (from > 0) {
      const prev = parseListLine(lines[from - 1] ?? '');
      if (!prev || indentWidth(prev.indent) < indent) break;
      from -= 1;
    }
    return expandToListBlock(lines, from, index);
  }
  return { start: index, end: index };
}

function nextMovableBlock(lines: string[], end: number): { start: number; end: number } | null {
  let index = end + 1;
  while (index < lines.length && !(lines[index] ?? '').trim()) index += 1;
  if (index >= lines.length) return null;
  return expandMovableBlock(lines, index, index);
}

function rangeHasList(lines: string[], start: number, end: number): boolean {
  for (let i = start; i <= end; i += 1) {
    if (parseListLine(lines[i] ?? '')) return true;
  }
  return false;
}

function indentLine(line: string): string {
  return `  ${line}`;
}

function outdentLine(line: string): string {
  if (line.startsWith('  ')) return line.slice(2);
  if (line.startsWith('\t')) return line.slice(1);
  if (line.startsWith(' ')) return line.slice(1);
  return line;
}

function leadingIndent(line: string): number {
  return indentWidth(line.match(/^[ \t]*/)?.[0] ?? '');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
