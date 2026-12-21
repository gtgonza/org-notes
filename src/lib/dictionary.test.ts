import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDictionaryWord,
  dictionaryHasWord,
  loadPersonalDictionary,
  mergeDictionary,
  removeDictionaryWord,
  sanitizeDictionaryWords,
  savePersonalDictionary,
} from './dictionary';

describe('personal dictionary entries', () => {
  it('adds, deduplicates, and matches acronyms case-insensitively', () => {
    const once = addDictionaryWord([], 'ENAP');
    expect(once).toEqual(['ENAP']);
    expect(addDictionaryWord(once, 'enap')).toEqual(['ENAP']);
    expect(addDictionaryWord(once, '  ENAP  ')).toEqual(['ENAP']);
    expect(dictionaryHasWord(once, 'ENAP')).toBe(true);
    expect(dictionaryHasWord(once, 'enap')).toBe(true);
    expect(dictionaryHasWord(once, 'Enap')).toBe(true);
  });

  it('removes a word regardless of casing and ignores invalid entries', () => {
    const words = addDictionaryWord(addDictionaryWord([], 'ENAP'), 'Zettelkasten');
    expect(removeDictionaryWord(words, 'enap')).toEqual(['Zettelkasten']);
    expect(addDictionaryWord(words, 'dos palabras')).toEqual(words);
    expect(addDictionaryWord(words, '   ')).toEqual(words);
    expect(sanitizeDictionaryWords(['ENAP', 'enap', 'hola mundo', 12, ''])).toEqual(['ENAP']);
  });
});

describe('personal dictionary persistence and merge', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips saved words through localStorage', () => {
    savePersonalDictionary({ words: ['enap', 'ENAP', 'Org'], updated: '2026-01-02T00:00:00.000Z' });
    expect(loadPersonalDictionary()).toEqual({
      words: ['enap', 'Org'],
      updated: '2026-01-02T00:00:00.000Z',
    });
  });

  it('unions local and remote words on first sync and prefers the newer stamp later', () => {
    const first = mergeDictionary(
      { words: ['ENAP'], updated: '2026-01-02T00:00:00.000Z' },
      { words: ['Zettelkasten'], updated: '2026-01-01T00:00:00.000Z' },
      { firstSync: true },
    );
    expect(first.dictionary.words).toEqual(['ENAP', 'Zettelkasten']);
    expect(first.upload).toBe(true);

    const newerRemote = mergeDictionary(
      { words: ['ENAP'], updated: '2026-01-02T00:00:00.000Z' },
      { words: ['Org'], updated: '2026-01-03T00:00:00.000Z' },
    );
    expect(newerRemote.dictionary.words).toEqual(['Org']);
    expect(newerRemote.upload).toBe(false);
  });
});
