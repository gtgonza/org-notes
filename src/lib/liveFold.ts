import type { Node as ProseNode } from '@tiptap/pm/model';
import type { GlobalFold } from '../types';
import { displayText, parseHeadingLine, parseHeadings } from './markdown';
import { indentWidth, parseListLine } from './lists';
import { hiddenLineSet, isHeadingFolded } from './fold';
import { docToMarkdown, type MdNode } from './liveMarkdown';

export interface FoldTarget {
  kind: 'heading' | 'listItem';
  line: number;
  foldable: boolean;
  folded: boolean;
  level?: number;
}

export function normalizePlain(text: string): string {
  return displayText(text.replace(/<\/?[^>]+>/g, ''));
}

export function createLineCursor(markdown: string) {
  const lines = markdown.split('\n');
  const used = new Set<number>();
  let index = 0;

  const take = (predicate: (line: string) => boolean): number => {
    for (let i = index; i < lines.length; i += 1) {
      if (used.has(i)) continue;
      if (predicate(lines[i] ?? '')) {
        used.add(i);
        index = i + 1;
        return i;
      }
    }
    for (let i = 0; i < lines.length; i += 1) {
      if (used.has(i)) continue;
      if (predicate(lines[i] ?? '')) {
        used.add(i);
        return i;
      }
    }
    return -1;
  };

  return {
    heading(text: string): number {
      const needle = normalizePlain(text);
      return take((line) => {
        const parsed = headingFromMarkdownLine(line);
        return Boolean(parsed && normalizePlain(parsed.text) === needle);
      });
    },
    listItem(text: string): number {
      const needle = normalizePlain(text);
      return take((line) => {
        const parsed = parseListLine(line);
        return Boolean(parsed && normalizePlain(parsed.content) === needle);
      });
    },
    block(text: string): number {
      const needle = normalizePlain(text);
      if (!needle) return -1;
      return take((line) => {
        const plain = normalizePlain(line.replace(/^#{1,6}\s+/, '').replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, ''));
        return plain === needle || plain.includes(needle) || normalizePlain(line).includes(needle);
      });
    },
  };
}

export function markdownLineAtDocPos(doc: ProseNode, pos: number, markdown = docToMarkdown(doc.toJSON() as MdNode)): number {
  const cursor = createLineCursor(markdown);
  let found = 0;
  let matched = false;
  doc.descendants((node, nodePos) => {
    if (matched) return false;
    const end = nodePos + node.nodeSize;
    const inside = pos >= nodePos && pos <= end;
    if (node.type.name === 'heading') {
      const line = cursor.heading(node.textContent);
      if (inside && line >= 0) {
        found = line;
        matched = true;
      }
      return;
    }
    if (node.type.name === 'listItem' || node.type.name === 'taskItem') {
      const text = node.firstChild?.textContent ?? node.textContent;
      const line = cursor.listItem(text);
      const first = node.firstChild;
      const inFirst = first ? pos >= nodePos + 1 && pos <= nodePos + 1 + first.nodeSize : inside;
      if (inFirst && line >= 0) {
        found = line;
        matched = true;
      }
      return;
    }
    if (node.isBlock && node.type.name !== 'doc' && node.type.name !== 'bulletList' && node.type.name !== 'orderedList' && node.type.name !== 'taskList' && node.textContent) {
      const line = cursor.block(node.textContent);
      if (inside && line >= 0) {
        found = line;
        matched = true;
      }
    }
    return undefined;
  });
  return found;
}

export function foldableHeadingLines(markdown: string, headings = parseHeadings(markdown)): Set<number> {
  const lines = markdown.split('\n');
  const result = new Set<number>();
  // Only the next nonempty line matters. A sibling or ancestor ends this section.
  headings.forEach((heading, index) => {
    const next = nextNonEmpty(lines, heading.line + 1);
    const following = headings[index + 1];
    if (next >= 0 && (following?.line !== next || following.level > heading.level)) result.add(heading.line);
  });
  return result;
}

export function headingHasContent(markdown: string, line: number): boolean {
  return foldableHeadingLines(markdown).has(line);
}

export function listItemHasContent(markdown: string, line: number): boolean {
  return listItemChildLines(markdown, line).length > 0;
}

export function listItemChildLines(markdown: string, line: number): number[] {
  const lines = markdown.split('\n');
  const parsed = parseListLine(lines[line] ?? '');
  if (!parsed) return [];
  const base = indentWidth(parsed.indent);
  const children: number[] = [];
  for (let i = line + 1; i < lines.length; i += 1) {
    const current = lines[i] ?? '';
    if (!current.trim()) {
      const next = nextNonEmpty(lines, i + 1);
      if (next < 0) break;
      if (!lineBelongsToItem(lines[next] ?? '', base)) break;
      continue;
    }
    if (!lineBelongsToItem(current, base)) break;
    children.push(i);
  }
  return children;
}

export function liveHiddenLines(markdown: string, folded: Iterable<number>, globalFold: GlobalFold): Set<number> {
  const hidden = hiddenLineSet(markdown, folded, globalFold);
  if (globalFold !== 'all') return hidden;
  for (const line of folded) {
    if (!listItemHasContent(markdown, line)) continue;
    for (const child of listItemChildLines(markdown, line)) hidden.add(child);
  }
  return hidden;
}

export function foldTargets(markdown: string, foldedLines: Iterable<number>, globalFold: GlobalFold): FoldTarget[] {
  const folded = new Set(foldedLines);
  const targets: FoldTarget[] = [];
  const headings = parseHeadings(markdown);
  const foldableLines = foldableHeadingLines(markdown, headings);
  headings.forEach((heading) => {
    const foldable = foldableLines.has(heading.line);
    targets.push({
      kind: 'heading',
      line: heading.line,
      level: heading.level,
      foldable,
      folded: foldable && isHeadingFolded(heading, folded, globalFold),
    });
  });
  markdown.split('\n').forEach((line, index) => {
    if (!parseListLine(line)) return;
    const foldable = listItemHasContent(markdown, index);
    targets.push({
      kind: 'listItem',
      line: index,
      foldable,
      folded: foldable && globalFold === 'all' && folded.has(index),
    });
  });
  return targets;
}

function headingFromMarkdownLine(line: string) {
  if (line.startsWith('\t')) return null;
  const indent = line.match(/^ */)?.[0].length ?? 0;
  if (indent > 3) return parseHeadingLine(line);
  return parseHeadingLine(line.slice(indent)) ?? parseHeadingLine(line);
}

function nextNonEmpty(lines: string[], from: number): number {
  for (let i = from; i < lines.length; i += 1) {
    if ((lines[i] ?? '').trim()) return i;
  }
  return -1;
}

function lineBelongsToItem(line: string, baseIndent: number): boolean {
  if (headingFromMarkdownLine(line) && leadingIndent(line) <= 3 && indentWidth(line.match(/^[ \t]*/)?.[0] ?? '') <= baseIndent) {
    return false;
  }
  const parsed = parseListLine(line);
  if (parsed) return indentWidth(parsed.indent) > baseIndent;
  return leadingIndent(line) > baseIndent;
}

function leadingIndent(line: string): number {
  return indentWidth(line.match(/^[ \t]*/)?.[0] ?? '');
}
