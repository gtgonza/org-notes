import type { Heading, TodoState } from '../types';
import { scanProtectedRegions } from './scan';

const HEADING_RE = /^(#{1,6})\s+(?:(TODO|DONE)\s+)?(.*)$/;

export function parseHeadingLine(line: string): Omit<Heading, 'line'> | null {
  const match = line.match(HEADING_RE);
  if (!match) return null;
  return {
    level: match[1].length,
    todo: (match[2] as TodoState | undefined) ?? null,
    text: match[3].trim(),
    raw: line,
  };
}

export function parseHeadings(body: string): Heading[] {
  const lines = body.split('\n');
  const headings: Heading[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  lines.forEach((line, index) => {
    const fence = line.match(/^(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        inFence = false;
      }
      return;
    }
    if (inFence) return;
    const parsed = parseHeadingLine(line);
    if (parsed) headings.push({ ...parsed, line: index });
  });

  return headings;
}

export function headingAtLine(body: string, line: number): Heading | null {
  return parseHeadings(body).find((h) => h.line === line) ?? null;
}

export function displayText(text: string): string {
  return text
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias || target)
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPlainText(body: string): string {
  const mask = scanProtectedRegions(body);
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    out += mask[i] ? ' ' : body[i];
  }
  return out
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$[^$\n]+\$/g, ' ')
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_, target, alias) => alias || target)
    .replace(/[#>*_`~\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
