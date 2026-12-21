import { describe, expect, it } from 'vitest';
import { decodeBase64, encodeBase64, parseRepo } from './github';

describe('github helpers', () => {
  it('parses owner/repo and roundtrips utf-8 base64', () => {
    expect(parseRepo('gtgonza/notas-privadas')).toEqual({ owner: 'gtgonza', name: 'notas-privadas' });
    const text = 'Mínimos cuadrados — β̂';
    expect(decodeBase64(encodeBase64(text))).toBe(text);
  });
});
