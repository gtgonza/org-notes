import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkpointEdits, recoverEdits, restoreCheckpoint } from './editRecovery';
import { createNote } from './notes';

describe('recovery across an interrupted write', () => {
  const stored = { ...createNote('A', []), updated: '2026-01-01', dirty: false };
  const edit = { ...stored, title: 'Nuevo', body: 'Última palabra', updated: '2026-01-02', dirty: true };
  afterEach(() => vi.unstubAllGlobals());

  it('only replaces the older version of the same note and keeps its metadata', () => {
    const current = { ...stored, folder: 'Trabajo' };
    expect(recoverEdits([current], [edit], [])[0]).toEqual({...edit, folder: 'Trabajo'});
    for (const other of [{...current, deleted: true}, {...current, created: 'other'},
      {...current, updated: '2026-01-03'}, {...current, updated: edit.updated}]) {
      expect(recoverEdits([other], [edit], [])[0]).toBe(other);
    }
  });

  it('never resurrects a missing note except a touched new draft', () => {
    expect(recoverEdits([], [edit], [])).toEqual([]);
    expect(recoverEdits([], [edit], [edit.id])).toEqual([edit]);
  });

  it('keeps the checkpoint until the write succeeds', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      setItem: data.set.bind(data), getItem: data.get.bind(data), removeItem: data.delete.bind(data),
    });
    checkpointEdits([edit]);
    await expect(restoreCheckpoint([stored], [], async () => { throw Error('abort'); })).rejects.toThrow('abort');
    expect(data.size).toBe(1);
    const save = vi.fn(async () => {});
    expect(await restoreCheckpoint([stored], [], save)).toEqual([edit]);
    expect(save).toHaveBeenCalledWith([edit]);
    expect(data.size).toBe(0);
  });
});
