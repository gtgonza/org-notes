const UNICODE_SPACE_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const PROTECTED_RE = /(`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\[\[[^\]]+\]\])/g;
const FENCE_RE = /^(`{3,}|~{3,})/;
const MARKDOWN_HINT_RE = /(^|\n)(#{1,6} |\s*[-*+] |\s*\d+\. |```|~~~|> |\$\$)/;

export function looksLikeMarkdown(text: string): boolean {
  return MARKDOWN_HINT_RE.test(text) || text.includes('**') || text.includes('[[') || text.includes('```');
}

export function normalizeUnicodeSpaces(text: string): string {
  return text.replace(UNICODE_SPACE_RE, ' ');
}

export function normalizeProseMarkdown(text: string): string {
  const source = normalizeUnicodeSpaces(text).replace(/\r\n?/g, '\n');
  let out = '';
  let cursor = 0;
  for (const match of source.matchAll(PROTECTED_RE)) {
    const start = match.index ?? 0;
    out += collapseProseSpaces(source.slice(cursor, start));
    out += match[0];
    cursor = start + match[0].length;
  }
  out += collapseProseSpaces(source.slice(cursor));
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
}

export function markdownLinesToPlain(lines: string[]): { text: string; hardBreakAfter: boolean[] } {
  const hardBreakAfter = lines.map((line) => /( {2,}|\\)$/.test(line.replace(/\t/g, '  ')));
  const pieces = lines.map((line, index) => {
    const stripped = line.replace(/\\$/, '').replace(/[ \t]+$/g, '');
    const normalized = normalizeProseMarkdown(stripped);
    return index === 0 ? normalized : normalized.replace(/^\s+/, '');
  });
  let text = '';
  pieces.forEach((piece, index) => {
    if (index === 0) {
      text = piece;
      return;
    }
    text += hardBreakAfter[index - 1] ? `\n${piece}` : `${text && piece ? ' ' : ''}${piece}`;
  });
  return { text: text.replace(/[ ]{2,}/g, ' ').trim(), hardBreakAfter };
}

export function normalizePastedText(text: string, options: { inCode?: boolean } = {}): string {
  const source = text.replace(/\r\n?/g, '\n');
  if (options.inCode) return source;
  if (looksLikeMarkdown(source)) return normalizePastedMarkdown(source);
  return normalizePastedProse(source);
}

export function normalizePastedHTML(html: string): string {
  if (!html.trim()) return html;
  return html.replace(/<(pre|code)\b[\s\S]*?<\/\1>/gi, (block) => `\u0000${block}\u0000`)
    .split('\u0000')
    .map((part, index) => (index % 2 === 1 ? part : normalizeHTMLFragment(part)))
    .join('');
}

function normalizePastedMarkdown(text: string): string {
  const lines = normalizeUnicodeSpaces(text).split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of lines) {
    const fence = line.match(FENCE_RE);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0] ?? '`';
        fenceLen = marker.length;
      } else if ((marker[0] ?? '') === fenceChar && marker.length >= fenceLen) {
        inFence = false;
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (!line.trim()) {
      out.push('');
      continue;
    }
    const indent = line.match(/^[ \t]*/)?.[0] ?? '';
    const body = line.slice(indent.length);
    out.push(`${indent}${normalizeProseMarkdown(body)}`);
  }
  return out.join('\n');
}

function normalizePastedProse(text: string): string {
  const blocks = normalizeUnicodeSpaces(text)
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => normalizeProseMarkdown(line))
        .filter(Boolean)
        .join(' ')
        .replace(/[ ]{2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean);
  return blocks.join('\n\n');
}

function collapseProseSpaces(text: string): string {
  return text.replace(/[ \t]{2,}/g, ' ');
}

function normalizeHTMLFragment(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#160;/gi, ' ')
    .replace(/&#x0*a0;/gi, ' ')
    .replace(UNICODE_SPACE_RE, ' ')
    .replace(/([^>])[ \t]{2,}/g, '$1 ');
}
