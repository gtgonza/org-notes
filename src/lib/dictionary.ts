export const DICTIONARY_STORAGE_KEY = 'org-notes-dictionary';
export const DICTIONARY_WORD_MAX = 40;

export interface PersonalDictionary {
  words: string[];
  updated: string;
}

export function emptyDictionary(updated = ''): PersonalDictionary {
  return { words: [], updated };
}

export function normalizeDictionaryWord(word: string): string {
  return word.trim().toLocaleLowerCase('es');
}

export function isDictionaryWord(word: string): boolean {
  const trimmed = word.trim();
  return trimmed.length > 0 && trimmed.length <= DICTIONARY_WORD_MAX && !/\s/.test(trimmed);
}

export function canAddDictionaryToken(token: string): boolean {
  return isDictionaryWord(token);
}

export function sanitizeDictionaryWords(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const words: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!isDictionaryWord(trimmed)) continue;
    const key = normalizeDictionaryWord(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    words.push(trimmed);
  }
  return words.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

export function dictionaryHasWord(words: readonly string[], word: string): boolean {
  const key = normalizeDictionaryWord(word);
  if (!key) return false;
  return words.some((item) => normalizeDictionaryWord(item) === key);
}

export function addDictionaryWord(words: readonly string[], word: string): string[] {
  const trimmed = word.trim();
  const current = sanitizeDictionaryWords([...words]);
  if (!isDictionaryWord(trimmed) || dictionaryHasWord(current, trimmed)) return current;
  return sanitizeDictionaryWords([...current, trimmed]);
}

export function removeDictionaryWord(words: readonly string[], word: string): string[] {
  const key = normalizeDictionaryWord(word);
  return sanitizeDictionaryWords(words.filter((item) => normalizeDictionaryWord(item) !== key));
}

export function parseDictionary(raw: unknown): PersonalDictionary {
  if (!raw || typeof raw !== 'object') return emptyDictionary();
  const data = raw as Record<string, unknown>;
  return {
    words: sanitizeDictionaryWords(data.words),
    updated: typeof data.updated === 'string' ? data.updated : '',
  };
}

export function loadPersonalDictionary(): PersonalDictionary {
  try {
    const raw = localStorage.getItem(DICTIONARY_STORAGE_KEY);
    if (!raw) return emptyDictionary();
    return parseDictionary(JSON.parse(raw) as unknown);
  } catch {
    return emptyDictionary();
  }
}

export function savePersonalDictionary(dictionary: PersonalDictionary): void {
  try {
    localStorage.setItem(
      DICTIONARY_STORAGE_KEY,
      JSON.stringify({
        words: sanitizeDictionaryWords(dictionary.words),
        updated: dictionary.updated,
      }),
    );
  } catch {
    // Ignore storage failures in private mode.
  }
}

export function dictionaryWordsEqual(a: readonly string[], b: readonly string[]): boolean {
  const left = sanitizeDictionaryWords([...a]);
  const right = sanitizeDictionaryWords([...b]);
  if (left.length !== right.length) return false;
  return left.every((word, index) => normalizeDictionaryWord(word) === normalizeDictionaryWord(right[index] ?? ''));
}

export function mergeDictionary(
  local: PersonalDictionary,
  remote: PersonalDictionary | null,
  options: { firstSync?: boolean } = {},
): { dictionary: PersonalDictionary; upload: boolean } {
  const localDict = parseDictionary(local);
  if (!remote) {
    return { dictionary: localDict, upload: localDict.words.length > 0 };
  }
  const remoteDict = parseDictionary(remote);
  if (options.firstSync) {
    const merged: PersonalDictionary = {
      words: sanitizeDictionaryWords([...remoteDict.words, ...localDict.words]),
      updated: newerStamp(localDict.updated, remoteDict.updated),
    };
    return { dictionary: merged, upload: !dictionaryWordsEqual(merged.words, remoteDict.words) };
  }
  if (remoteDict.updated > localDict.updated) return { dictionary: remoteDict, upload: false };
  if (localDict.updated > remoteDict.updated) {
    return { dictionary: localDict, upload: !dictionaryWordsEqual(localDict.words, remoteDict.words) };
  }
  return { dictionary: remoteDict, upload: false };
}

function newerStamp(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}
