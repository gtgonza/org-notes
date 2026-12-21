import type { GlobalFold, Note } from '../types';
import { parseHeadingLine, parseHeadings } from './markdown';
import { hiddenLineSet, isHeadingFolded } from './fold';
import { escapeHtml, renderMath } from './math';
import { parseChecklistLine } from './todos';
import { resolveNote } from './wikilinks';

export interface RenderOptions {
  notes: Note[];
  foldedLines: number[];
  globalFold: GlobalFold;
}

export function renderMarkdown(body: string, options: RenderOptions): string {
  const lines = body.split('\n');
  const hidden = hiddenLineSet(body, options.foldedLines, options.globalFold);
  const headings = parseHeadings(body);
  const html: string[] = [];
  let i = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let fenceLang = '';
  let fenceBuf: string[] = [];
  let listBuf: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  let quote: string[] = [];

  const flushPara = () => {
    if (!para.length) return;
    html.push(`<p>${inline(para.join(' '), options.notes)}</p>`);
    para = [];
  };
  const flushList = () => {
    if (!listBuf.length || !listType) return;
    html.push(`<${listType}>${listBuf.join('')}</${listType}>`);
    listBuf = [];
    listType = null;
  };
  const flushQuote = () => {
    if (!quote.length) return;
    html.push(`<blockquote>${inline(quote.join(' '), options.notes)}</blockquote>`);
    quote = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
    flushQuote();
  };

  while (i < lines.length) {
    if (hidden.has(i) && !inFence) {
      i += 1;
      continue;
    }
    const line = lines[i];
    const fence = line.match(/^(`{3,}|~{3,})(.*)$/);

    if (inFence) {
      if (fence && fence[1][0] === fenceChar && fence[1].length >= fenceLen) {
        html.push(
          `<pre data-line="${i}"><code class="language-${escapeHtml(fenceLang)}">${escapeHtml(fenceBuf.join('\n'))}</code></pre>`,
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
      i += 1;
      continue;
    }

    if (line.trim() === '$$') {
      flushAll();
      const start = i;
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== '$$') {
        if (!hidden.has(i)) buf.push(lines[i]);
        i += 1;
      }
      html.push(`<div class="math-display" data-line="${start}">${renderMath(buf.join('\n'), true)}</div>`);
      i += 1;
      continue;
    }

    const displayOneLine = line.trim().match(/^\$\$(.+)\$\$$/);
    if (displayOneLine) {
      flushAll();
      html.push(`<div class="math-display" data-line="${i}">${renderMath(displayOneLine[1], true)}</div>`);
      i += 1;
      continue;
    }

    const heading = parseHeadingLine(line);
    if (heading) {
      flushAll();
      const folded = isHeadingFolded(
        { ...heading, line: i },
        options.foldedLines,
        options.globalFold,
      );
      const todo = heading.todo
        ? `<button type="button" class="todo-pill ${heading.todo === 'DONE' ? 'done' : ''}" data-action="toggle-todo" data-line="${i}">${heading.todo}</button>`
        : '';
      html.push(
        `<div class="heading-row level-${heading.level}" data-line="${i}">` +
          `<button type="button" class="fold-btn" data-action="toggle-fold" data-line="${i}" aria-label="Plegar sección"><svg class="section-chevron ${folded ? 'closed' : 'open'}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10.2 12 14l4-3.8"/></svg></button>` +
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
      flushList();
      quote.push(quoteMatch[1]);
      i += 1;
      continue;
    }
    flushQuote();

    const check = parseChecklistLine(line);
    if (check) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listBuf.push(
        `<li class="task" data-line="${i}"><button type="button" class="check ${check.done ? 'done' : ''}" data-action="toggle-todo" data-line="${i}" aria-label="Cambiar pendiente">${check.done ? '✓' : ''}</button><span>${inline(check.text, options.notes)}</span></li>`,
      );
      i += 1;
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ul) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listBuf.push(`<li data-line="${i}">${inline(ul[1], options.notes)}</li>`);
      i += 1;
      continue;
    }

    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ol) {
      flushPara();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listBuf.push(`<li data-line="${i}">${inline(ol[1], options.notes)}</li>`);
      i += 1;
      continue;
    }

    if (!line.trim()) {
      flushAll();
      i += 1;
      continue;
    }

    flushList();
    para.push(line);
    i += 1;
  }

  if (inFence) {
    html.push(`<pre><code>${escapeHtml(fenceBuf.join('\n'))}</code></pre>`);
  }
  flushAll();

  if (headings.length === 0 && html.length === 0) {
    return '<p class="empty">Esta nota está vacía.</p>';
  }
  return html.join('\n');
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
