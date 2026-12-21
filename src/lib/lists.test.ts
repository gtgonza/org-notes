import { describe, expect, it } from 'vitest';
import { continueListOnEnter, indentListLine, parseListLine } from './lists';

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

  it('exits the list when Enter is pressed on an empty item', () => {
    expect(continueListOnEnter('- ', 2)).toEqual({
      current: '',
      next: '',
      cursor: 0,
      exitList: true,
    });
    expect(continueListOnEnter('  * ', 4)?.exitList).toBe(true);
    expect(continueListOnEnter('- [ ] ', 6)?.current).toBe('');
    expect(continueListOnEnter('2. ', 3)?.exitList).toBe(true);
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
