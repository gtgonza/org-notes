import { findMathMatches } from './inlineMath';
import { indentWidth, parseListLine, type ParsedListLine } from './lists';
import { parseHeadingLine } from './markdown';
import { markdownLine, normalizeUnicodeSpaces } from './whitespace';
import type { TodoState } from '../types';

export interface MdMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface MdNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: MdNode[];
  text?: string;
  marks?: MdMark[];
}

interface ListItemDraft {
  indent: number;
  parsed: ParsedListLine;
  lines: string[];
  body: Array<{ kind: 'paragraph'; lines: string[] } | { kind: 'child'; item: ListItemDraft }>;
}

const FENCE_RE = /^(`{3,}|~{3,})(.*)$/;
const HEADING_TODO_RE = /^(TODO|DONE)\s+/;

export function markdownToDoc(markdown: string): MdNode {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const content = normalizeBlocks(parseBlocks(lines, 0, lines.length));
  if (!content.length) content.push(emptyParagraph());
  return { type: 'doc', content };
}

export function docToMarkdown(doc: MdNode): string {
  return joinMarkdownBlocks(normalizeBlocks(doc.content ?? []).map(encodeBlock));
}

// Keep the live editor and import/export on exactly the same spacing rules.
export interface MarkdownBlock {
  node: MdNode;
  text: string;
  lines: number;
}

function encodeBlock(node: MdNode): MarkdownBlock {
  const text = serializeBlock(node, 0);
  return { node, text, lines: text.split('\n').length };
}

export function encodeTopLevel(node: MdNode): MarkdownBlock[] {
  return normalizeBlocks([node]).map(encodeBlock);
}

export function joinMarkdownBlocks(blocks: MarkdownBlock[], starts?: number[], offsets?: number[]): string {
  if (!blocks.length) return '';
  const parts: string[] = [];
  let line = 0, offset = 0;
  blocks.forEach(({ node, text, lines }, index) => {
    if (index > 0) {
      const blank = Boolean(node.attrs?.blankBefore) || needsBlankLine(blocks[index - 1].node, node);
      parts.push(blank ? '\n\n' : '\n');
      offset += blank ? 2 : 1;
      if (blank) line++;
    }
    starts?.push(line);
    offsets?.push(offset);
    offset += text.length;
    parts.push(text);
    line += lines;
  });
  return parts.join('').replace(/\n*$/, '\n');
}

export function roundTripMarkdown(markdown: string): string {
  return docToMarkdown(markdownToDoc(markdown));
}

export function markdownHasMath(markdown: string): boolean {
  return findMathMatches(markdown).length > 0;
}

function emptyParagraph(): MdNode {
  return { type: 'paragraph' };
}

function parseBlocks(lines: string[], from: number, to: number): MdNode[] {
  const nodes: MdNode[] = [];
  let i = from;
  let blankBefore = false;

  const push = (node: MdNode) => {
    if (blankBefore) node.attrs = { ...(node.attrs ?? {}), blankBefore: true };
    nodes.push(node);
    blankBefore = false;
  };

  while (i < to) {
    const line = lines[i] ?? '';
    const fence = line.match(FENCE_RE);
    if (fence) {
      const marker = fence[1];
      const lang = fence[2].trim();
      const buf: string[] = [];
      i += 1;
      while (i < to) {
        const current = lines[i] ?? '';
        const close = current.match(FENCE_RE);
        if (close && close[1][0] === marker[0] && close[1].length >= marker.length) {
          i += 1;
          break;
        }
        buf.push(current);
        i += 1;
      }
      push({
        type: 'codeBlock',
        attrs: { language: lang || null },
        content: buf.length ? [{ type: 'text', text: buf.join('\n') }] : undefined,
      });
      continue;
    }

    if (line.trim() === '$$') {
      let close = i+1;
      while (close < to && lines[close].trim() !== '$$') close++;
      if (close < to) {
        push({ type:'blockMath', attrs:{latex:lines.slice(i+1,close).join('\n')} });
        i = close+1;
        continue;
      }
    }

    const displayOneLine = line.trim().match(/^\$\$(.+)\$\$$/);
    if (displayOneLine) {
      push({ type: 'blockMath', attrs: { latex: displayOneLine[1] } });
      i += 1;
      continue;
    }

    const heading = headingFromLine(line);
    if (heading) {
      push({
        type: 'heading',
        attrs: { level: Math.min(heading.level, 6), todo: heading.todo },
        content: inlineFromMarkdownLines([heading.text]),
      });
      i += 1;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      push({ type: 'horizontalRule' });
      i += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < to && /^>\s?/.test(lines[i] ?? '')) {
        quote.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      const content = parseBlocks(quote, 0, quote.length);
      push({ type: 'blockquote', content: content.length ? content : [emptyParagraph()] });
      continue;
    }

    if (parseListLine(line)) {
      const collected = collectList(lines, i, to);
      collected.lists.forEach((list, listIndex) => {
        if (listIndex === 0) push(list);
        else nodes.push(list);
      });
      i = collected.next;
      continue;
    }

    if (!line.trim()) {
      blankBefore = nodes.length > 0;
      i += 1;
      continue;
    }

    const para: string[] = [line];
    i += 1;
    while (i < to) {
      const next = lines[i] ?? '';
      if (!next.trim()) break;
      if (FENCE_RE.test(next) || headingFromLine(next) || parseListLine(next) || /^>\s?/.test(next)) break;
      if (next.trim() === '$$' || /^\$\$.+\$\$$/.test(next.trim()) || /^\s*([-*_])\1{2,}\s*$/.test(next)) break;
      para.push(next);
      i += 1;
    }
    push({ type: 'paragraph', content: inlineFromMarkdownLines(para) });
  }

  return nodes;
}

function headingFromLine(line: string): ReturnType<typeof parseHeadingLine> {
  if (line.startsWith('\t')) return null;
  const indent = line.match(/^ */)?.[0].length ?? 0;
  if (indent > 3) return null;
  return parseHeadingLine(line.slice(indent));
}

function leadingIndent(line: string): number {
  return indentWidth(line.match(/^[ \t]*/)?.[0] ?? '');
}

function listContinues(lines: string[], index: number, to: number): boolean {
  let i = index;
  while (i < to && !(lines[i] ?? '').trim()) i += 1;
  if (i >= to) return false;
  const line = lines[i] ?? '';
  if (headingFromLine(line)) return false;
  const parsed = parseListLine(line);
  if (parsed) return indentWidth(parsed.indent) > 0;
  return leadingIndent(line) > 0;
}

function collectList(lines: string[], start: number, to: number): { lists: MdNode[]; next: number } {
  const roots: ListItemDraft[] = [];
  const stack: ListItemDraft[] = [];
  let i = start;

  let pendingBlank = false;

  const ownerForIndent = (indent: number) => {
    let owner = stack[stack.length - 1];
    for (let s = stack.length - 1; s >= 0; s -= 1) {
      if (stack[s].indent < indent) {
        owner = stack[s];
        break;
      }
    }
    return owner;
  };

  const attachContinuation = (text: string, indent: number) => {
    const owner = ownerForIndent(indent);
    if (!owner) return;
    const last = owner.body[owner.body.length - 1];
    if (!pendingBlank && last?.kind === 'paragraph') {
      last.lines.push(text);
      return;
    }
    if (!pendingBlank && !owner.body.length) {
      owner.lines.push(text);
      return;
    }
    owner.body.push({ kind: 'paragraph', lines: [text] });
  };

  while (i < to) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      if (!stack.length || !listContinues(lines, i, to)) break;
      pendingBlank = true;
      i += 1;
      continue;
    }
    if (headingFromLine(line)) break;

    const parsed = parseListLine(line);
    if (parsed) {
      const item: ListItemDraft = { indent: indentWidth(parsed.indent), parsed, lines: [parsed.content], body: [] };
      while (stack.length && item.indent <= stack[stack.length - 1].indent) stack.pop();
      if (!stack.length) roots.push(item);
      else stack[stack.length - 1].body.push({ kind: 'child', item });
      stack.push(item);
      pendingBlank = false;
      i += 1;
      continue;
    }

    if (stack.length && leadingIndent(line) > 0) {
      attachContinuation(line, leadingIndent(line));
      pendingBlank = false;
      i += 1;
      continue;
    }
    break;
  }

  return { lists: forestToLists(roots), next: i };
}

function forestToLists(nodes: ListItemDraft[]): MdNode[] {
  const lists: MdNode[] = [];
  let i = 0;
  while (i < nodes.length) {
    const kind = listKind(nodes[i]);
    const group: ListItemDraft[] = [];
    while (i < nodes.length && listKind(nodes[i]) === kind) {
      group.push(nodes[i]);
      i += 1;
    }
    lists.push(buildList(kind, group));
  }
  return lists;
}

function listKind(item: ListItemDraft): 'taskList' | 'orderedList' | 'bulletList' {
  if (item.parsed.kind === 'checkbox') return 'taskList';
  if (item.parsed.kind === 'numbered') return 'orderedList';
  return 'bulletList';
}

function buildList(kind: 'taskList' | 'orderedList' | 'bulletList', items: ListItemDraft[]): MdNode {
  const content = items.map((item) => itemToNode(item, kind));
  if (kind === 'orderedList') {
    return {
      type: 'orderedList',
      attrs: { start: items[0]?.parsed.number ?? 1 },
      content,
    };
  }
  return { type: kind, content };
}

function itemToNode(item: ListItemDraft, kind: 'taskList' | 'orderedList' | 'bulletList'): MdNode {
  const content: MdNode[] = [{ type: 'paragraph', content: inlineFromMarkdownLines(item.lines) }];
  let i = 0;
  while (i < item.body.length) {
    const part = item.body[i];
    if (part.kind === 'paragraph') {
      content.push({ type: 'paragraph', content: inlineFromMarkdownLines(part.lines) });
      i += 1;
      continue;
    }
    const group: ListItemDraft[] = [];
    const groupKind = listKind(part.item);
    while (i < item.body.length) {
      const next = item.body[i];
      if (next.kind !== 'child' || listKind(next.item) !== groupKind) break;
      group.push(next.item);
      i += 1;
    }
    content.push(buildList(groupKind, group));
  }
  if (kind === 'taskList') {
    return {
      type: 'taskItem',
      attrs: { checked: Boolean(item.parsed.checked) },
      content,
    };
  }
  return { type: 'listItem', content };
}

function isListType(type: string): boolean {
  return type === 'bulletList' || type === 'orderedList' || type === 'taskList';
}

function normalizeBlocks(nodes: MdNode[]): MdNode[] {
  const out: MdNode[] = [];
  for (const node of nodes) {
    if (isListType(node.type)) {
      out.push(...splitListAroundHeadings(node));
      continue;
    }
    if (node.content) {
      out.push({ ...node, content: normalizeBlocks(node.content) });
      continue;
    }
    out.push(node);
  }
  return out;
}

function splitListAroundHeadings(list: MdNode): MdNode[] {
  const out: MdNode[] = [];
  let pending: MdNode[] = [];

  const flush = () => {
    if (!pending.length) return;
    out.push({ ...list, content: pending });
    pending = [];
  };

  for (const item of list.content ?? []) {
    const kept: MdNode[] = [];
    const children = item.content ?? [];
    let sawHeading = false;
    for (const child of children) {
      if (child.type === 'heading') {
        sawHeading = true;
        if (kept.length) pending.push({ ...item, content: kept.splice(0, kept.length) });
        flush();
        out.push(child);
        continue;
      }
      if (!sawHeading) {
        kept.push(child);
        continue;
      }
      if (isListType(child.type)) {
        flush();
        out.push(...splitListAroundHeadings(child));
        continue;
      }
      flush();
      out.push(child);
    }
    if (!sawHeading) pending.push(item);
    else if (kept.length) pending.push({ ...item, content: kept });
  }
  flush();
  return out;
}

function inlineFromMarkdownLines(lines: string[]): MdNode[] | undefined {
  const nodes: MdNode[] = [];
  let previousBreak=false;
  lines.forEach((line, index) => {
    const {text:cleaned,hardBreak}=markdownLine(line);
    if (index > 0) {
      if (previousBreak) nodes.push({type:'hardBreak'});
      else if (nodes.length && cleaned) appendInlineSpace(nodes);
    }
    previousBreak=hardBreak;
    const inline = parseInline(cleaned) ?? [];
    nodes.push(...inline);
  });
  return nodes.length ? nodes : undefined;
}

function appendInlineSpace(nodes: MdNode[]) {
  const last = nodes[nodes.length - 1];
  if (last?.type === 'text') {
    if (!(last.text ?? '').endsWith(' ')) last.text = `${last.text ?? ''} `;
    return;
  }
  nodes.push({ type: 'text', text: ' ' });
}

export function parseInline(text: string): MdNode[] | undefined {
  if (!text) return undefined;
  text = text.replace(/\n+/g, ' ');
  const nodes: MdNode[] = [];
  const math = findMathMatches(text).filter(match => !match.display);
  let cursor = 0;
  let mathIndex = 0;

  const pushText = (value: string, marks?: MdMark[]) => {
    if (!value) return;
    const last = nodes[nodes.length - 1];
    if (last?.type === 'text' && sameMarks(last.marks, marks) && !marks?.some((mark) => mark.type === 'code')) {
      last.text = `${last.text ?? ''}${value}`;
      return;
    }
    nodes.push(marks?.length ? { type: 'text', text: value, marks } : { type: 'text', text: value });
  };

  while (cursor < text.length) {
    const nextMath = math[mathIndex];
    if (nextMath && nextMath.start === cursor) {
      nodes.push({
        type: nextMath.display ? 'blockMath' : 'inlineMath',
        attrs: { latex: nextMath.latex },
      });
      cursor = nextMath.end;
      mathIndex += 1;
      continue;
    }

    const limit = nextMath ? nextMath.start : text.length;
    const consumed = consumeInlineToken(text, cursor, limit, pushText, nodes);
    cursor = consumed > cursor ? consumed : cursor + 1;
  }

  return nodes.length ? nodes : undefined;
}

function consumeInlineToken(
  text: string,
  cursor: number,
  limit: number,
  pushText: (value: string, marks?: MdMark[]) => void,
  nodes: MdNode[],
): number {
  const slice = text.slice(cursor, limit);

  if (slice.startsWith('<!--ink:')) {
    const match=/^<!--ink:([a-z0-9_-]{0,48}):([0-6])-->/.exec(slice);
    if (match) {
      nodes.push({type:'inkSheet',attrs:{key:match[1],indent:Number(match[2])}});
      return cursor+match[0].length;
    }
  }
  if (slice.startsWith('\\*')) {
    pushText('*');
    return cursor + 2;
  }

  if (slice.startsWith('`')) {
    const close = slice.indexOf('`', 1);
    if (close > 1) {
      pushText(slice.slice(1, close), [{ type: 'code' }]);
      return cursor + close + 1;
    }
  }

  if (slice.startsWith('[[')) {
    const close = slice.indexOf(']]');
    if (close > 2) {
      const inner = slice.slice(2, close);
      const [targetPart, alias] = splitOnce(inner, '|');
      const [target, heading] = splitOnce(targetPart, '#');
      nodes.push({
        type: 'wikiLink',
        attrs: {
          target: target.trim(),
          alias: alias?.trim() || null,
          heading: heading?.trim() || null,
        },
      });
      return cursor + close + 2;
    }
  }

  const link = slice.match(/^\[([^\]]+)\]\((https?:[^)]+)\)/);
  if (link) {
    nodes.push({
      type: 'text',
      text: link[1],
      marks: [{ type: 'link', attrs: { href: link[2] } }],
    });
    return cursor + link[0].length;
  }

  if (slice.startsWith('**')) {
    const close = slice.indexOf('**', 2);
    if (close > 2) {
      const inner = parseInline(slice.slice(2, close)) ?? [];
      for (const node of inner) nodes.push(addMark(node, { type: 'bold' }));
      return cursor + close + 2;
    }
  }

  if (slice.startsWith('~~')) {
    const close = slice.indexOf('~~', 2);
    if (close > 2) {
      const inner = parseInline(slice.slice(2, close)) ?? [];
      for (const node of inner) nodes.push(addMark(node, { type: 'strike' }));
      return cursor + close + 2;
    }
  }

  if (slice.startsWith('*') && !slice.startsWith('**')) {
    const close = findClosingItalic(slice);
    if (close > 1) {
      const inner = parseInline(slice.slice(1, close)) ?? [];
      for (const node of inner) nodes.push(addMark(node, { type: 'italic' }));
      return cursor + close + 1;
    }
  }

  const tag = slice.match(/^#([\p{L}\p{N}_/-]+)/u);
  if (tag && (cursor === 0 || /[\s([{"']/.test(text[cursor - 1] ?? ''))) {
    pushText(tag[0], [{ type: 'tag', attrs: { tag: tag[1] } }]);
    return cursor + tag[0].length;
  }

  const due = slice.match(/^@(\d{4}-\d{2}-\d{2})\b/);
  if (due && (cursor === 0 || /\s/.test(text[cursor - 1] ?? ''))) {
    pushText(due[0], [{ type: 'dueDate', attrs: { iso: due[1] } }]);
    return cursor + due[0].length;
  }

  let next = 1;
  while (cursor + next < limit) {
    const ch = text[cursor + next] ?? '';
    const ahead = text.slice(cursor + next, limit);
    if (
      ch === '`' ||
      (ch==='<' && ahead.startsWith('<!--ink:')) ||
      ch === '[' ||
      ch === '*' ||
      (ch === '\\' && text[cursor + next + 1] === '*') ||
      ch === '~' ||
      (ch === '#' && (cursor + next === 0 || /[\s([{"']/.test(text[cursor + next - 1] ?? ''))) ||
      (ch === '@' && (cursor + next === 0 || /\s/.test(text[cursor + next - 1] ?? '')))
    ) {
      break;
    }
    if (ahead.startsWith('**') || ahead.startsWith('~~')) break;
    next += 1;
  }
  pushText(text.slice(cursor, cursor + next));
  return cursor + next;
}

function findClosingItalic(slice: string): number {
  for (let i = 1; i < slice.length; i += 1) {
    if (slice[i] === '*' && slice[i - 1] !== '*' && slice[i + 1] !== '*') return i;
  }
  return -1;
}

function splitOnce(value: string, sep: string): [string, string | undefined] {
  const index = value.indexOf(sep);
  if (index === -1) return [value, undefined];
  return [value.slice(0, index), value.slice(index + sep.length)];
}

function addMark(node: MdNode, mark: MdMark): MdNode {
  if (node.type === 'text') {
    return { ...node, marks: [...(node.marks ?? []), mark] };
  }
  if (node.content) {
    return { ...node, content: node.content.map((child) => addMark(child, mark)) };
  }
  return node;
}

function sameMarks(a?: MdMark[], b?: MdMark[]): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

export function serializeBlock(node: MdNode, indent: number): string {
  switch (node.type) {
    case 'heading': {
      const level = Number(node.attrs?.level ?? 1);
      const todo = node.attrs?.todo as TodoState | null | undefined;
      const text = serializeInline(node.content);
      return `${'#'.repeat(level)} ${todo ? `${todo} ` : ''}${text}`.trimEnd();
    }
    case 'paragraph':
      return serializeInline(node.content);
    case 'blockquote': {
      const inner = (node.content ?? []).map((child) => serializeBlock(child, 0)).join('\n');
      return inner
        .split('\n')
        .map((line) => `> ${line}`.trimEnd())
        .join('\n');
    }
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = node.content?.map((child) => child.text ?? '').join('') ?? '';
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    case 'horizontalRule':
      return '---';
    case 'blockMath':
      return `$$\n${String(node.attrs?.latex ?? '')}\n$$`;
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return serializeList(node, indent);
    default:
      return serializeInline(node.content) || (node.text ?? '');
  }
}

function serializeList(node: MdNode, indent: number): string {
  const pad = '  '.repeat(indent);
  const items = node.content ?? [];
  return items
    .map((item, index) => {
      const marker =
        node.type === 'orderedList'
          ? `${Number(node.attrs?.start ?? 1) + index}. `
          : node.type === 'taskList'
            ? `- [${item.attrs?.checked ? 'x' : ' '}] `
            : '- ';
      const [first, ...rest] = item.content ?? [];
      const head = first?.type === 'paragraph' ? serializeInline(first.content) : serializeBlock(first ?? emptyParagraph(), 0);
      const headLines = head.split('\n');
      const renderedHead = headLines
        .map((line, lineIndex) => (lineIndex === 0 ? `${pad}${marker}${line}` : `${pad}  ${line}`))
        .join('\n');
      const nested = rest
        .map((child) => serializeListChild(child, indent + 1))
        .filter(Boolean)
        .join('\n');
      return nested ? `${renderedHead}\n${nested}` : renderedHead;
    })
    .join('\n');
}

function serializeListChild(node: MdNode, indent: number): string {
  if (node.type === 'paragraph') {
    const pad = '  '.repeat(indent);
    return serializeInline(node.content)
      .split('\n')
      .map((line) => `${pad}${line}`.trimEnd())
      .join('\n');
  }
  if (node.type === 'heading') {
    return serializeBlock(node, 0);
  }
  return serializeBlock(node, indent);
}

function serializeInline(content?: MdNode[]): string {
  if (!content?.length) return '';
  return content.map((node, index) => {
    // Dollar delimiters are ambiguous next to currency, digits and other math.
    if (node.type === 'inlineMath') {
      const prev = content[index - 1];
      const next = content[index + 1];
      if (String(node.attrs?.latex ?? '').includes('$') || prev?.type === 'inlineMath' || next?.type === 'inlineMath' ||
          /[\p{L}\p{N}$]$/u.test(prev?.text ?? '') || /^[\d$]/.test(next?.text ?? '')) {
        return '\\(' + String(node.attrs?.latex ?? '') + '\\)';
      }
    }
    return serializeInlineNode(node);
  }).join('');
}

function serializeInlineNode(node: MdNode): string {
  if (node.type==='inkSheet') return '<!--ink:'+String(node.attrs?.key??'')+':'+Number(node.attrs?.indent??0)+'-->';
  if (node.type === 'wikiLink') {
    const target = String(node.attrs?.target ?? '');
    const heading = node.attrs?.heading ? `#${String(node.attrs.heading)}` : '';
    const alias = node.attrs?.alias ? `|${String(node.attrs.alias)}` : '';
    return `[[${target}${heading}${alias}]]`;
  }
  if (node.type === 'inlineMath') return `$${String(node.attrs?.latex ?? '')}$`;
  if (node.type === 'blockMath') return `$$${String(node.attrs?.latex ?? '')}$$`;
  if (node.type === 'hardBreak') return '  \n';
  if (node.type !== 'text') return serializeInline(node.content);

  let text = node.text ?? '';
  const marks = node.marks ?? [];
  const code = marks.some((mark) => mark.type === 'code');
  if (code) return `\`${text}\``;
  text = normalizeUnicodeSpaces(text).replace(/[ \t]{2,}/g, ' ');
  if (!marks.length && /\*.+\*/.test(text)) text = text.replaceAll('*','\\*');
  const link = marks.find((mark) => mark.type === 'link');
  if (marks.some((mark) => mark.type === 'italic')) text = `*${text}*`;
  if (marks.some((mark) => mark.type === 'bold')) text = `**${text}**`;
  if (marks.some((mark) => mark.type === 'strike')) text = `~~${text}~~`;
  if (link) text = `[${text}](${String(link.attrs?.href ?? '')})`;
  return text;
}

function needsBlankLine(prev: MdNode, next: MdNode): boolean {
  if (isListType(prev.type) && isListType(next.type)) return false;
  // A single newline is parsed as a soft space, not an Enter between paragraphs.
  if (prev.type === 'paragraph' && next.type === 'paragraph') return Boolean(prev.content?.length && next.content?.length);
  if (prev.type === 'heading' && next.type === 'heading') return false;
  return true;
}

export function headingTodoFromText(text: string): { todo: TodoState | null; text: string } {
  const match = text.match(HEADING_TODO_RE);
  if (!match) return { todo: null, text };
  return { todo: match[1] as TodoState, text: text.slice(match[0].length) };
}

export function lineNumberAtPos(markdown: string, snippet: string): number {
  const index = markdown.indexOf(snippet);
  if (index <= 0) return 0;
  return markdown.slice(0, index).split('\n').length - 1;
}
