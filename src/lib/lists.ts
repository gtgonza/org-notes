export type ListKind = 'bullet' | 'checkbox' | 'numbered';

export interface ParsedListLine {
  indent: string;
  kind: ListKind;
  marker: string;
  content: string;
  bullet?: '-' | '*' | '+';
  checked?: boolean;
  number?: number;
}

export interface ListEnterResult {
  current: string;
  next: string;
  cursor: number;
  exitList: boolean;
}

const LIST_RE = /^(\s*)(?:([-*+])\s+(?:(\[[ xX]\])(?:\s+|$))?|(\d+)\.\s+)(.*)$/;

export function parseListLine(line: string): ParsedListLine | null {
  const match = line.match(LIST_RE);
  if (!match) return null;
  const indent = match[1] ?? '';
  if (match[4] != null) {
    const number = Number(match[4]);
    return {
      indent,
      kind: 'numbered',
      marker: `${match[4]}. `,
      content: match[5] ?? '',
      number,
    };
  }
  const bullet = (match[2] ?? '-') as '-' | '*' | '+';
  const checkbox = match[3];
  if (checkbox) {
    return {
      indent,
      kind: 'checkbox',
      marker: `${bullet} [ ] `,
      content: match[5] ?? '',
      bullet,
      checked: checkbox.toLowerCase() === '[x]',
    };
  }
  return {
    indent,
    kind: 'bullet',
    marker: `${bullet} `,
    content: match[5] ?? '',
    bullet,
  };
}

export function isListLine(line: string): boolean {
  return parseListLine(line) != null;
}

export function continueListOnEnter(line: string, cursor: number): ListEnterResult | null {
  const parsed = parseListLine(line);
  if (!parsed) return null;
  const prefixLength = parsed.indent.length + parsed.marker.length;
  const content = parsed.content;
  if (!content.trim()) {
    return {
      current: '',
      next: '',
      cursor: 0,
      exitList: true,
    };
  }

  const splitAt = Math.max(cursor, prefixLength);
  const before = line.slice(0, splitAt);
  const after = line.slice(splitAt);
  const nextMarker =
    parsed.kind === 'numbered'
      ? `${(parsed.number ?? 1) + 1}. `
      : parsed.kind === 'checkbox'
        ? `${parsed.bullet ?? '-'} [ ] `
        : parsed.marker;

  return {
    current: before,
    next: `${parsed.indent}${nextMarker}${after}`,
    cursor: parsed.indent.length + nextMarker.length,
    exitList: false,
  };
}

export function indentListLine(line: string, direction: 1 | -1): string {
  if (!isListLine(line) && direction === 1) return line;
  if (direction === 1) return `  ${line}`;
  if (line.startsWith('  ')) return line.slice(2);
  if (line.startsWith('\t')) return line.slice(1);
  if (line.startsWith(' ')) return line.slice(1);
  return line;
}
