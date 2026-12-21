import { describe, expect, it } from 'vitest';
import { backspaceListItem, continueListOnEnter, indentListLine, parseListLine } from './lists';

describe('smart list continuation', () => {
  it('continues bullet markers and preserves indentation', () => {
    expect(continueListOnEnter('- leche', 7)).toEqual({
      current: '- leche',
      next: '- ',
      cursor: 2,
      exitList: false,
    });
    expect(continueListOnEnter('  * pan', 7)?.next).toBe('  * ');
    expect(continueListOnEnter('+ cafe', 6)?.next).toBe('+ ');
  });

  it('continues checkboxes as unchecked items', () => {
    expect(continueListOnEnter('- [x] hecho', 11)).toEqual({
      current: '- [x] hecho',
      next: '- [ ] ',
      cursor: 6,
      exitList: false,
    });
    expect(continueListOnEnter('  - [X] listo', 13)?.next).toBe('  - [ ] ');
  });

  it('increments numbered lists', () => {
    expect(continueListOnEnter('1. uno', 6)).toEqual({
      current: '1. uno',
      next: '2. ',
      cursor: 3,
      exitList: false,
    });
    expect(continueListOnEnter('  9. nueve', 10)?.next).toBe('  10. ');
  });

  it('exits the list when Enter is pressed on an empty top-level item', () => {
    expect(continueListOnEnter('- ', 2)).toEqual({
      current: '',
      next: '',
      cursor: 0,
      exitList: true,
    });
    expect(continueListOnEnter('- [ ] ', 6)?.current).toBe('');
    expect(continueListOnEnter('2. ', 3)?.exitList).toBe(true);
  });

  it('outdents one level when Enter is pressed on an empty indented item', () => {
    expect(continueListOnEnter('    - ', 6)).toEqual({
      current: '  - ',
      next: '',
      cursor: 4,
      exitList: false,
      replaceOnly: true,
    });
    expect(continueListOnEnter('  - ', 4)).toEqual({
      current: '- ',
      next: '',
      cursor: 2,
      exitList: false,
      replaceOnly: true,
    });
    expect(continueListOnEnter('    1. ', 7)?.current).toBe('  1. ');
    expect(continueListOnEnter('  - [ ] ', 8)?.current).toBe('- [ ] ');
    expect(continueListOnEnter('\t- ', 3)?.current).toBe('- ');
  });

  it('splits a list item at the cursor and keeps the marker on the next line', () => {
    expect(continueListOnEnter('- hola mundo', 6)).toEqual({
      current: '- hola',
      next: '-  mundo',
      cursor: 2,
      exitList: false,
    });
  });

  it('indents and outdents list items by two spaces', () => {
    expect(indentListLine('- item', 1)).toBe('  - item');
    expect(indentListLine('  - item', -1)).toBe('- item');
    expect(indentListLine('1. uno', 1)).toBe('  1. uno');
    expect(parseListLine('  - [ ] tarea')?.kind).toBe('checkbox');
  });
});

describe('list backspace outdent', () => {
  it('steps an empty indented item out one level at a time', () => {
    expect(backspaceListItem('    - ', 6)).toEqual({ line: '  - ', cursor: 4 });
    expect(backspaceListItem('  - ', 4)).toEqual({ line: '- ', cursor: 2 });
    expect(backspaceListItem('- ', 2)).toEqual({ line: '', cursor: 0 });
  });

  it('outdents or strips the marker when the caret is at the start of the item text', () => {
    expect(backspaceListItem('    - texto', 6)).toEqual({ line: '  - texto', cursor: 4 });
    expect(backspaceListItem('  - texto', 4)).toEqual({ line: '- texto', cursor: 2 });
    expect(backspaceListItem('- texto', 2)).toEqual({ line: 'texto', cursor: 0 });
    expect(backspaceListItem('  1. uno', 5)).toEqual({ line: '1. uno', cursor: 3 });
    expect(backspaceListItem('1. uno', 3)).toEqual({ line: 'uno', cursor: 0 });
    expect(backspaceListItem('  - [x] hecho', 8)).toEqual({ line: '- [x] hecho', cursor: 6 });
  });

  it('leaves native Backspace alone when the caret is not at the content start', () => {
    expect(backspaceListItem('    - texto', 8)).toBeNull();
    expect(backspaceListItem('- texto', 0)).toBeNull();
    expect(backspaceListItem('párrafo', 3)).toBeNull();
  });
});
