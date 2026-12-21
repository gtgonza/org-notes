import type { GlobalFold, Note } from '../types';
import { parseHeadingLine, parseHeadings } from './markdown';
import { hiddenLineSet, isHeadingFolded } from './fold';
import { indentWidth, parseListLine, type ParsedListLine } from './lists';
import { escapeHtml, renderMath } from './math';
import { resolveNote } from './wikilinks';

export interface RenderOptions {
  notes: Note[];
  foldedLines: number[];
  globalFold: GlobalFold;
}

interface ListNode {
  line: number;
  indent: number;
  type: 'ul' | 'ol';
  parsed: ParsedListLine;
  text: string;
  children: ListNode[];
}

const FOLD_SVG = (folded: boolean) =>
  `<svg class="section-chevron ${folded ? 'closed' : 'open'}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10.2 12 14l4-3.8"/></svg>`;

export function renderMarkdown(body: string, options: RenderOptions): string {
  const lines = body.split('\n');
  const hidden = hiddenLineSet(body, options.foldedLines, options.globalFold);
  const headings = parseHeadings(body);
  const html = renderLines(lines, options, hidden, 0, lines.length, 0);

  if (headings.length === 0 && html.length === 0) {
    return '<p class="empty">Esta nota está vacía.</p>';
  }
  return html.join('\n');
}

function renderLines(
  lines: string[],
  options: RenderOptions,
  hidden: Set<number>,
  from: number,
  to: number,
  lineOffset: number,
): string[] {
  const html: string[] = [];
  let i = from;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let fenceLang = '';
  let fenceBuf: string[] = [];
  let fenceStart = 0;
  let para: string[] = [];
  let quote: string[] = [];
  const folded = new Set(options.foldedLines);

  const sourceLine = (index: number) => lineOffset + index;

  const flushPara = () => {
    if (!para.length) return;
    html.push(`<p>${inline(para.join(' '), options.notes)}</p>`);
    para = [];
  };
  const flushQuote = () => {
    if (!quote.length) return;
    html.push(`<blockquote>${inline(quote.join(' '), options.notes)}</blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushQuote();
  };

  while (i < to) {
    const abs = sourceLine(i);
    if (hidden.has(abs) && !inFence) {
      i += 1;
      continue;
    }
    const line = lines[i];
    const fence = line.match(/^(`{3,}|~{3,})(.*)$/);

    if (inFence) {
      if (fence && fence[1][0] === fenceChar && fence[1].length >= fenceLen) {
        html.push(
          `<pre data-line="${sourceLine(fenceStart)}"><code class="language-${escapeHtml(fenceLang)}">${escapeHtml(fenceBuf.join('\n'))}</code></pre>`,
        );
        inFence = false;
        fenceBuf = [];
      } else {
        fenceBuf.push(line);
      }
      i += 1;
      continue;
    }

    if (fence) {
      flushAll();
      inFence = true;
      fenceChar = fence[1][0];
      fenceLen = fence[1].length;
      fenceLang = fence[2].trim();
      fenceStart = i;
      i += 1;
      continue;
    }

    if (line.trim() === '$$') {
      flushAll();
      const start = abs;
      const buf: string[] = [];
      i += 1;
      while (i < to && lines[i].trim() !== '$$') {
        if (!hidden.has(sourceLine(i))) buf.push(lines[i]);
        i += 1;
      }
      html.push(`<div class="math-display" data-line="${start}">${renderMath(buf.join('\n'), true)}</div>`);
      i += 1;
      continue;
    }

    const displayOneLine = line.trim().match(/^\$\$(.+)\$\$$/);
    if (displayOneLine) {
      flushAll();
      html.push(`<div class="math-display" data-line="${abs}">${renderMath(displayOneLine[1], true)}</div>`);
      i += 1;
      continue;
    }

    const heading = parseHeadingLine(line);
    if (heading) {
      flushAll();
      const foldedHeading = isHeadingFolded(
        { ...heading, line: abs },
        options.foldedLines,
        options.globalFold,
      );
      const todo = heading.todo
        ? `<button type="button" class="todo-pill ${heading.todo === 'DONE' ? 'done' : ''}" data-action="toggle-todo" data-line="${abs}">${heading.todo}</button>`
        : '';
      html.push(
        `<div class="heading-row level-${heading.level}" data-line="${abs}">` +
          `<button type="button" class="fold-btn" data-action="toggle-fold" data-line="${abs}" aria-label="Plegar sección">${FOLD_SVG(foldedHeading)}</button>` +
          `<h${heading.level} id="${slugAnchor(heading.text)}">${todo}${inline(heading.text, options.notes)}</h${heading.level}>` +
          `</div>`,
      );
      i += 1;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flushAll();
      html.push('<hr />');
      i += 1;
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      flushPara();
      const toggleEnd = toggleBlockEnd(lines, i, to, hidden, lineOffset);
      if (toggleEnd != null) {
        flushQuote();
        html.push(renderToggleBlock(lines, i, toggleEnd, options, hidden, folded, lineOffset));
        i = toggleEnd;
        continue;
      }
      quote.push(quoteMatch[1]);
      i += 1;
      continue;
    }
    flushQuote();

    if (parseListLine(line)) {
      flushPara();
      const consumed = collectListBlock(lines, i, to, hidden, lineOffset);
      html.push(renderListForest(consumed.roots, options, folded));
      i = consumed.next;
      continue;
    }

    if (!line.trim()) {
      flushAll();
      i += 1;
      continue;
    }

    para.push(line);
    i += 1;
  }

  if (inFence) {
    html.push(`<pre><code>${escapeHtml(fenceBuf.join('\n'))}</code></pre>`);
  }
  flushAll();
  return html;
}

function toggleBlockEnd(
  lines: string[],
  start: number,
  to: number,
  hidden: Set<number>,
  lineOffset: number,
): number | null {
  let j = start + 1;
  while (j < to && hidden.has(lineOffset + j)) j += 1;
  if (j >= to) return null;
  const next = lines[j];
  if (!next.trim()) return null;
  if (/^\s*>/.test(next)) return null;
  if (!/^[ \t]/.test(next)) return null;

  let end = j + 1;
  while (end < to) {
    if (hidden.has(lineOffset + end)) {
      end += 1;
      continue;
    }
    const current = lines[end];
    if (!current.trim()) {
      let k = end + 1;
      while (k < to && (!lines[k].trim() || hidden.has(lineOffset + k))) k += 1;
      if (k < to && /^[ \t]/.test(lines[k]) && !/^\s*>/.test(lines[k])) {
        end = k;
        continue;
      }
      break;
    }
    if (/^[ \t]/.test(current) && !/^\s*>/.test(current)) {
      end += 1;
      continue;
    }
    break;
  }
  return end;
}

function renderToggleBlock(
  lines: string[],
  start: number,
  end: number,
  options: RenderOptions,
  hidden: Set<number>,
  folded: Set<number>,
  lineOffset: number,
): string {
  const abs = lineOffset + start;
  const title = (lines[start].match(/^>\s?(.*)$/)?.[1] ?? '').trim();
  const isFolded = folded.has(abs);
  const inner = lines.slice(start + 1, end);
  const visibleInner = inner.filter((_, index) => !hidden.has(lineOffset + start + 1 + index));
  const count = visibleInner.filter((entry) => entry.trim()).length;
  const view = lines.slice();
  const dedented = dedentLines(inner);
  for (let k = 0; k < dedented.length; k += 1) view[start + 1 + k] = dedented[k];
  const body = isFolded
    ? ''
    : `<div class="toggle-body">${renderLines(view, options, hidden, start + 1, end, lineOffset).join('\n')}</div>`;
  const badge = isFolded
    ? `<span class="fold-badge">${count}</span><span class="fold-ellipsis">…</span>`
    : '';
  return (
    `<div class="toggle-block${isFolded ? ' folded' : ''}" data-line="${abs}">` +
    `<div class="toggle-head">` +
    `<button type="button" class="fold-btn" data-action="toggle-fold" data-line="${abs}" aria-label="Plegar bloque" aria-expanded="${isFolded ? 'false' : 'true'}">${FOLD_SVG(isFolded)}</button>` +
    `<div class="toggle-title">${inline(title, options.notes)}${badge}</div>` +
    `</div>${body}</div>`
  );
}

function dedentLines(lines: string[]): string[] {
  let min = Infinity;
  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(/^[ \t]*/);
    min = Math.min(min, match?.[0].length ?? 0);
  }
  if (!Number.isFinite(min) || min <= 0) return lines;
  return lines.map((line) => (line.trim() ? line.slice(Math.min(min, line.length)) : line));
}

function collectListBlock(
  lines: string[],
  start: number,
  to: number,
  hidden: Set<number>,
  lineOffset: number,
): { roots: ListNode[]; next: number } {
  const items: ListNode[] = [];
  let i = start;
  while (i < to) {
    if (hidden.has(lineOffset + i)) {
      i += 1;
      continue;
    }
    const line = lines[i];
    const parsed = parseListLine(line);
    if (parsed) {
      items.push({
        line: lineOffset + i,
        indent: indentWidth(parsed.indent),
        type: parsed.kind === 'numbered' ? 'ol' : 'ul',
        parsed,
        text: parsed.content,
        children: [],
      });
      i += 1;
      continue;
    }
    if (items.length && /^[ \t]+\S/.test(line) && !parseHeadingLine(line)) {
      items[items.length - 1].text = `${items[items.length - 1].text} ${line.trim()}`.trim();
      i += 1;
      continue;
    }
    break;
  }
  return { roots: nestListItems(items), next: i };
}

function nestListItems(items: ListNode[]): ListNode[] {
  const roots: ListNode[] = [];
  const stack: ListNode[] = [];
  for (const item of items) {
    while (stack.length && item.indent <= stack[stack.length - 1].indent) stack.pop();
    if (!stack.length) roots.push(item);
    else stack[stack.length - 1].children.push(item);
    stack.push(item);
  }
  return roots;
}

function renderListForest(nodes: ListNode[], options: RenderOptions, folded: Set<number>): string {
  if (!nodes.length) return '';
  const parts: string[] = [];
  let i = 0;
  while (i < nodes.length) {
    const type = nodes[i].type;
    const group: ListNode[] = [];
    while (i < nodes.length && nodes[i].type === type) {
      group.push(nodes[i]);
      i += 1;
    }
    parts.push(`<${type}>${group.map((node) => renderListItem(node, options, folded)).join('')}</${type}>`);
  }
  return parts.join('');
}

function renderListItem(node: ListNode, options: RenderOptions, folded: Set<number>): string {
  const hasChildren = node.children.length > 0;
  const isFolded = hasChildren && folded.has(node.line);
  const count = countDescendants(node);
  const fold = hasChildren
    ? `<button type="button" class="fold-btn list-fold" data-action="toggle-fold" data-line="${node.line}" aria-label="Plegar lista" aria-expanded="${isFolded ? 'false' : 'true'}">${FOLD_SVG(isFolded)}</button>`
    : '';
  const badge = isFolded
    ? `<span class="fold-badge">${count}</span><span class="fold-ellipsis">…</span>`
    : '';
  const nested = hasChildren && !isFolded ? renderListForest(node.children, options, folded) : '';
  const classes = [
    node.parsed.kind === 'checkbox' ? 'task' : '',
    hasChildren ? 'has-children' : '',
    isFolded ? 'folded' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const classAttr = classes ? ` class="${classes}"` : '';

  if (node.parsed.kind === 'checkbox') {
    const done = Boolean(node.parsed.checked);
    return (
      `<li${classAttr} data-line="${node.line}">` +
      fold +
      `<button type="button" class="check ${done ? 'done' : ''}" data-action="toggle-todo" data-line="${node.line}" aria-label="Cambiar pendiente">${done ? '✓' : ''}</button>` +
      `<span>${inline(node.text, options.notes)}${badge}</span>` +
      nested +
      `</li>`
    );
  }

  return `<li${classAttr} data-line="${node.line}">${fold}${inline(node.text, options.notes)}${badge}${nested}</li>`;
}

function countDescendants(node: ListNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countDescendants(child), 0);
}

function slugAnchor(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function inline(text: string, notes: Note[]): string {
  const slots: string[] = [];
  const stash = (html: string) => {
    const key = `\u0000${slots.length}\u0000`;
    slots.push(html);
    return key;
  };

  let out = text;

  out = out.replace(/`([^`]+)`/g, (_, code: string) => stash(`<code>${escapeHtml(code)}</code>`));

  out = out.replace(/\$\$([^$]+)\$\$/g, (_, tex: string) => stash(renderMath(tex, true)));
  out = out.replace(/\$([^$\n]+)\$/g, (_, tex: string) => stash(renderMath(tex, false)));

  out = out.replace(/\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_, target: string, heading: string | undefined, alias: string | undefined) => {
    const resolved = resolveNote(target, notes);
    const label = escapeHtml(alias || target);
    const missing = resolved ? '' : ' missing';
    const id = resolved ? escapeHtml(resolved.id) : '';
    const hash = heading ? `#${slugAnchor(heading)}` : '';
    return stash(
      `<a href="#/n/${encodeURIComponent(resolved?.slug || target)}${hash}" class="wikilink${missing}" data-action="wikilink" data-target="${escapeHtml(target)}" data-id="${id}">${label}</a>`,
    );
  });

  out = escapeHtml(out);

  out = out.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  out = out.replace(/(^|[\s(])#([\p{L}\p{N}_/-]+)/gu, '$1<a href="#tag" class="tag" data-action="tag" data-tag="$2">#$2</a>');

  out = out.replace(/\u0000(\d+)\u0000/g, (_, idx: string) => slots[Number(idx)] ?? '');
  return out;
}
