import {
  canAddDictionaryToken,
  dictionaryHasWord,
} from './dictionary';

export interface SpellIssue {
  id: string;
  offset: number;
  length: number;
  snippet: string;
  message: string;
  replacements: string[];
}

export const SPELLCHECK_ERROR = 'No se pudo conectar con el corrector';
export const LANGUAGETOOL_URL = 'https://api.languagetool.org/v2/check';

const WIKILINK_RE = /\[\[[^\]]+\]\]/g;
const TAG_RE = /(^|[\s([{"'])#([\p{L}\p{N}_/-]+)/gu;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const DISPLAY_MATH_RE = /\$\$[\s\S]+?\$\$/g;
const INLINE_MATH_RE = /\$[^$\n]+\$/g;

export function spellcheckMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(false);
  markFencedCode(text, mask);
  markMatches(text, mask, INLINE_CODE_RE);
  markMatches(text, mask, DISPLAY_MATH_RE);
  markMatches(text, mask, INLINE_MATH_RE);
  markMatches(text, mask, WIKILINK_RE);
  markTags(text, mask);
  return mask;
}

export function maskNoteForSpellcheck(text: string): string {
  const mask = spellcheckMask(text);
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    out += mask[i] && ch !== '\n' ? ' ' : ch;
  }
  return out;
}

export function applySpellReplacement(text: string, offset: number, length: number, replacement: string): string {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) return text;
  if (offset > text.length || offset + length > text.length) return text;
  return `${text.slice(0, offset)}${replacement}${text.slice(offset + length)}`;
}

export function resolveSpellIssue(
  text: string,
  issue: Pick<SpellIssue, 'offset' | 'length' | 'snippet'>,
): { offset: number; length: number } | null {
  if (issue.offset >= 0 && issue.offset + issue.length <= text.length) {
    if (text.slice(issue.offset, issue.offset + issue.length) === issue.snippet) {
      return { offset: issue.offset, length: issue.length };
    }
  }
  if (!issue.snippet) return null;
  const nearby = text.indexOf(issue.snippet, Math.max(0, issue.offset - 24));
  if (nearby !== -1) return { offset: nearby, length: issue.snippet.length };
  const anywhere = text.indexOf(issue.snippet);
  if (anywhere !== -1) return { offset: anywhere, length: issue.snippet.length };
  return null;
}

export function reindexSpellIssues(
  issues: SpellIssue[],
  appliedId: string,
  offset: number,
  length: number,
  replacement: string,
): SpellIssue[] {
  const delta = replacement.length - length;
  const end = offset + length;
  return issues
    .filter((issue) => issue.id !== appliedId)
    .filter((issue) => issue.offset + issue.length <= offset || issue.offset >= end)
    .map((issue) => (issue.offset >= end ? { ...issue, offset: issue.offset + delta } : issue));
}

export function flaggedSpellToken(text: string, offset: number, length: number): string {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0) return '';
  if (offset > text.length || offset + length > text.length) return '';
  return text.slice(offset, offset + length).trim();
}

export function canAddSpellTokenToDictionary(token: string): boolean {
  return canAddDictionaryToken(token);
}

export function issueMatchesDictionaryWord(
  text: string,
  issue: Pick<SpellIssue, 'offset' | 'length' | 'snippet'>,
  word: string,
): boolean {
  const token = flaggedSpellToken(text, issue.offset, issue.length) || issue.snippet.trim();
  if (!canAddSpellTokenToDictionary(token)) return false;
  return dictionaryHasWord([word], token);
}

export function filterSpellIssuesByDictionary(
  text: string,
  issues: SpellIssue[],
  dictionary: readonly string[],
): SpellIssue[] {
  if (!dictionary.length) return issues;
  return issues.filter((issue) => {
    const token = flaggedSpellToken(text, issue.offset, issue.length) || issue.snippet.trim();
    if (!canAddSpellTokenToDictionary(token)) return true;
    return !dictionaryHasWord(dictionary, token);
  });
}

export function issuesFromLanguageTool(
  text: string,
  payload: unknown,
  dictionary: readonly string[] = [],
): SpellIssue[] {
  const mask = spellcheckMask(text);
  const matches = isRecord(payload) && Array.isArray(payload.matches) ? payload.matches : [];
  const issues: SpellIssue[] = [];

  matches.forEach((match, index) => {
    if (!isRecord(match)) return;
    const offset = Number(match.offset);
    const length = Number(match.length);
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length <= 0) return;
    if (offset + length > text.length) return;
    if (rangeIsMasked(mask, offset, length)) return;
    const snippet = text.slice(offset, offset + length);
    if (!snippet.trim()) return;
    if (shouldSkipDictionaryMatch(text, offset, length, match, dictionary)) return;
    const replacements = Array.isArray(match.replacements)
      ? match.replacements
          .map((item) => (isRecord(item) && typeof item.value === 'string' ? item.value : ''))
          .filter(Boolean)
          .slice(0, 4)
      : [];
    const message = typeof match.message === 'string' && match.message.trim()
      ? match.message.trim()
      : 'Posible error de ortografía o gramática.';
    issues.push({
      id: `${offset}:${length}:${index}`,
      offset,
      length,
      snippet,
      message,
      replacements,
    });
  });

  return issues;
}

export async function checkSpanishNote(
  text: string,
  fetchImpl: typeof fetch = fetch,
  dictionary: readonly string[] = [],
): Promise<SpellIssue[]> {
  const masked = maskNoteForSpellcheck(text);
  const body = new URLSearchParams();
  body.set('text', masked);
  body.set('language', 'es');

  let response: Response;
  try {
    response = await fetchImpl(LANGUAGETOOL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    throw new Error(SPELLCHECK_ERROR);
  }

  if (!response.ok) throw new Error(SPELLCHECK_ERROR);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(SPELLCHECK_ERROR);
  }

  return issuesFromLanguageTool(text, payload, dictionary);
}

function shouldSkipDictionaryMatch(
  text: string,
  offset: number,
  length: number,
  match: Record<string, unknown>,
  dictionary: readonly string[],
): boolean {
  if (!dictionary.length) return false;
  if (!isSpellingOrUnknownMatch(match)) return false;
  const token = flaggedSpellToken(text, offset, length);
  if (!canAddSpellTokenToDictionary(token)) return false;
  return dictionaryHasWord(dictionary, token);
}

function isSpellingOrUnknownMatch(match: Record<string, unknown>): boolean {
  const rule = isRecord(match.rule) ? match.rule : null;
  if (!rule) return true;
  const issueType = typeof rule.issueType === 'string' ? rule.issueType.toLowerCase() : '';
  const ruleId = typeof rule.id === 'string' ? rule.id : '';
  const category = isRecord(rule.category) && typeof rule.category.id === 'string' ? rule.category.id : '';
  if (issueType === 'misspelling' || issueType === 'typographical' || issueType === 'unknownword') return true;
  if (category === 'TYPOS' || category === 'CASING') return true;
  return /MORFOLOGIK|SPELLER|HUNSPELL|TYPOS/i.test(ruleId);
}

function markFencedCode(text: string, mask: boolean[]) {
  const lines = text.split('\n');
  let offset = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const fence = line.match(/^(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0] ?? '`';
        fenceLen = marker.length;
        mark(mask, offset, offset + line.length);
      } else if ((marker[0] ?? '') === fenceChar && marker.length >= fenceLen) {
        mark(mask, offset, offset + line.length);
        inFence = false;
      } else {
        mark(mask, offset, offset + line.length);
      }
    } else if (inFence) {
      mark(mask, offset, offset + line.length);
    }
    offset += line.length + 1;
  }
}

function markMatches(text: string, mask: boolean[], pattern: RegExp) {
  const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (rangeIsMasked(mask, match.index, match[0].length) && mask[match.index]) continue;
    mark(mask, match.index, match.index + match[0].length);
  }
}

function markTags(text: string, mask: boolean[]) {
  const re = new RegExp(TAG_RE.source, TAG_RE.flags);
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const hashIndex = match.index + match[1].length;
    if (mask[hashIndex]) continue;
    const lineStart = text.lastIndexOf('\n', hashIndex - 1) + 1;
    const linePrefix = text.slice(lineStart, hashIndex);
    if (/^#{1,6}\s*$/.test(linePrefix) || /^#{1,6}$/.test(text.slice(lineStart, hashIndex + 1))) continue;
    if (/^#{1,6}\s/.test(text.slice(lineStart)) && hashIndex === lineStart) continue;
    mark(mask, hashIndex, hashIndex + 1 + match[2].length);
  }
}

function rangeIsMasked(mask: boolean[], start: number, length: number): boolean {
  for (let i = start; i < start + length && i < mask.length; i += 1) {
    if (mask[i]) return true;
  }
  return false;
}

function mark(mask: boolean[], start: number, end: number) {
  for (let i = start; i < end && i < mask.length; i += 1) mask[i] = true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}
