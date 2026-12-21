import { describe, expect, it } from 'vitest';
import { emptyMetadata, mergeMetadata, parseMetadata, serializeMetadata, stripDeletedFolders } from './orgNotesMeta';

describe('org-notes metadata', () => {
  it('parses and serializes a human-readable metadata file', () => {
    const parsed = parseMetadata(`{
      "version": 1,
      "updated": "2026-01-01T00:00:00.000Z",
      "sectionColors": { "Estudio": "#6b7c5a" },
      "pinnedNotes": ["inbox"],
      "pinnedFolders": ["Estudio"],
      "emptyFolders": ["Archivo"]
    }`);
    expect(parsed?.sectionColors.Estudio).toBe('#6b7c5a');
    expect(parsed?.pinnedNotes).toEqual(['inbox']);
    expect(serializeMetadata(parsed!)).toContain('"pinnedFolders"');
  });

  it('returns null for missing or invalid metadata instead of throwing', () => {
    expect(parseMetadata('nope')).toBeNull();
  });

  it('merges non-conflicting pin and color edits from two devices', () => {
    const base = {
      ...emptyMetadata('2026-01-01T00:00:00.000Z'),
      sectionColors: { Estudio: '#6b7c5a' },
      pinnedNotes: ['inbox'],
    };
    const local = {
      ...base,
      updated: '2026-01-02T00:00:00.000Z',
      pinnedNotes: ['inbox', 'guia'],
    };
    const remote = {
      ...base,
      updated: '2026-01-03T00:00:00.000Z',
      sectionColors: { Estudio: '#6b7c5a', Trabajo: '#9a5c3e' },
    };
    const merged = mergeMetadata(base, local, remote, { localDirty: true, lastSynced: true });
    expect(merged.pinnedNotes.sort()).toEqual(['guia', 'inbox']);
    expect(merged.sectionColors).toEqual({ Estudio: '#6b7c5a', Trabajo: '#9a5c3e' });
  });

  it('pulls remote metadata on a fresh device that has not customized anything', () => {
    const remote = {
      ...emptyMetadata('2026-01-03T00:00:00.000Z'),
      pinnedFolders: ['Estudio'],
    };
    const merged = mergeMetadata(null, emptyMetadata(), remote, { localDirty: false, lastSynced: false });
    expect(merged.pinnedFolders).toEqual(['Estudio']);
  });

  it('drops deleted sections from colors, pins, and empty folders', () => {
    const stripped = stripDeletedFolders(
      {
        ...emptyMetadata(),
        sectionColors: { '2026': '#6b7c5a', Estudio: '#4f7a72' },
        pinnedFolders: ['2026', 'Estudio'],
        emptyFolders: ['2026', 'Trabajo'],
      },
      ['2026'],
    );
    expect(stripped.sectionColors).toEqual({ Estudio: '#4f7a72' });
    expect(stripped.pinnedFolders).toEqual(['Estudio']);
    expect(stripped.emptyFolders).toEqual(['Trabajo']);
  });
});
