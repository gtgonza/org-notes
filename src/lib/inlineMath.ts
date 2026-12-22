export interface MathMatch {
  start: number;
  end: number;
  latex: string;
  display: boolean;
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

function isLetterOrDigit(ch: string | undefined): boolean {
  return Boolean(ch && LETTER_OR_DIGIT.test(ch));
}

function isWhitespace(ch: string | undefined): boolean {
  return ch == null || /\s/.test(ch);
}

export function canOpenInlineMath(text: string, index: number): boolean {
  if (text[index] !== '$' || text[index + 1] === '$') return false;
  if (isWhitespace(text[index + 1])) return false;
  if (isLetterOrDigit(text[index - 1])) return false;
  return true;
}

export function canCloseInlineMath(text: string, index: number): boolean {
  if (text[index] !== '$' || text[index + 1] === '$' || text[index - 1] === '$') return false;
  if (isWhitespace(text[index - 1])) return false;
  if (text[index + 1] != null && /\d/.test(text[index + 1] ?? '')) return false;
  return true;
}

export function findMathMatches(text: string): MathMatch[] {
  const matches: MathMatch[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === '`' ) {
      const close = text.indexOf('`', i + 1);
      i = close === -1 ? text.length : close + 1;
      continue;
    }

    if (text.startsWith('\\(', i)) {
      const close = text.indexOf('\\)', i + 2);
      if (close > i + 2 && !text.slice(i, close).includes('\n')) {
        matches.push({ start: i, end: close + 2, latex: text.slice(i + 2, close), display: false });
        i = close + 2;
        continue;
      }
    }

    if (text.startsWith('$$', i)) {
      const close = text.indexOf('$$', i + 2);
      if (close !== -1) {
        const latex = text.slice(i + 2, close);
        if (latex.trim()) {
          matches.push({ start: i, end: close + 2, latex, display: true });
          i = close + 2;
          continue;
        }
      }
    }

    if (canOpenInlineMath(text, i)) {
      let j = i + 1;
      let found = -1;
      while (j < text.length) {
        if (text[j] === '\n') break;
        if (text[j] === '`' ) {
          const close = text.indexOf('`', j + 1);
          j = close === -1 ? text.length : close + 1;
          continue;
        }
        if (text[j] === '$' && canCloseInlineMath(text, j)) {
          found = j;
          break;
        }
        j += 1;
      }
      if (found !== -1) {
        const latex = text.slice(i + 1, found);
        if (latex.trim() && !latex.includes('$')) {
          matches.push({ start: i, end: found + 1, latex, display: false });
          i = found + 1;
          continue;
        }
      }
    }

    i += 1;
  }
  return matches;
}

export function replaceMath(
  text: string,
  replace: (match: MathMatch) => string,
): string {
  const matches = findMathMatches(text);
  if (!matches.length) return text;
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += text.slice(cursor, match.start);
    out += replace(match);
    cursor = match.end;
  }
  out += text.slice(cursor);
  return out;
}

export function maskMathRegions(text: string, mask: boolean[]): void {
  for (const match of findMathMatches(text)) {
    for (let i = match.start; i < match.end && i < mask.length; i += 1) {
      if (text[i] !== '\n') mask[i] = true;
    }
  }
}
