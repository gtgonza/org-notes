import { describe, expect, it } from 'vitest';
import {
  applyDueDateAtCursor,
  applyWikilinkAtCursor,
  backspaceListInDocument,
  continueListInDocument,
  indentListsInDocument,
  lineAtOffset,
  lineIndexAtOffset,
  offsetForLine,
  toggleTodoAtOffset,
} from './editor';
import { dateQueryAt } from './dates';
import { wikilinkQueryAt } from './wikilinks';

const NOTE = '# Guía\nHola mundo cruel\n- leche\n- [ ] pan\n1. uno\n## TODO Revisar @\n';

describe('line at offset', () => {
  it('maps a caret in the middle of a word to that line and column', () => {
    const offset = NOTE.indexOf('mundo') + 2;
    expect(lineIndexAtOffset(NOTE, offset)).toBe(1);
    expect(lineAtOffset(NOTE, offset)).toEqual({
      index: 1,
      start: NOTE.indexOf('Hola'),
      end: NOTE.indexOf('\n- leche'),
      line: 'Hola mundo cruel',
    });
    expect(NOTE[offset]).toBe('n');
  });

  it('treats a caret on a newline as the end of that line', () => {
    const newline = NOTE.indexOf('\n');
    expect(lineAtOffset(NOTE, newline).line).toBe('# Guía');
    expect(lineIndexAtOffset(NOTE, newline + 1)).toBe(1);
    expect(offsetForLine(NOTE, 2)).toBe(NOTE.indexOf('- leche'));
  });

  it('clamps offsets past the document and handles an empty body', () => {
    expect(lineAtOffset('', 4)).toEqual({ index: 0, start: 0, end: 0, line: '' });
    expect(lineIndexAtOffset(NOTE, NOTE.length + 20)).toBe(NOTE.split('\n').length - 1);
  });
});

describe('list continuation in a document', () => {
  it('continues a bullet on the current line and places the caret after the new marker', () => {
    const body = 'intro\n- leche\noutro';
    const cursor = body.indexOf('leche') + 'leche'.length;
    const next = continueListInDocument(body, cursor, cursor);
    expect(next?.body).toBe('intro\n- leche\n- \noutro');
    expect(next?.start).toBe('intro\n- leche\n- '.length);
  });

  it('exits an empty list item without adding a new line', () => {
    const body = '- leche\n- \nfin';
    const cursor = body.indexOf('- \n') + 2;
    const next = continueListInDocument(body, cursor, cursor);
    expect(next?.body).toBe('- leche\n\nfin');
    expect(next?.start).toBe('- leche\n'.length);
  });

  it('outdents an empty indented item on Enter instead of leaving the list', () => {
    const body = '- padre\n    - \nfin';
    const cursor = body.indexOf('    - ') + 6;
    const next = continueListInDocument(body, cursor, cursor);
    expect(next?.body).toBe('- padre\n  - \nfin');
    expect(next?.start).toBe('- padre\n  - '.length);
  });

  it('outdents with Backspace at the start of list content', () => {
    const body = '    - texto';
    const next = backspaceListInDocument(body, 6, 6);
    expect(next?.body).toBe('  - texto');
    expect(next?.start).toBe(4);
    expect(backspaceListInDocument('- texto', 2, 2)?.body).toBe('texto');
  });

  it('leaves native Enter alone when the caret is not on a list line', () => {
    expect(continueListInDocument('Hola mundo', 4, 4)).toBeNull();
    expect(continueListInDocument('- leche', 0, 3)).toBeNull();
  });

  it('indents and outdents every selected list line', () => {
    const body = '- uno\n- dos\ntexto\n- tres';
    const indented = indentListsInDocument(body, 0, body.indexOf('texto'), 1);
    expect(indented?.body).toBe('  - uno\n  - dos\ntexto\n- tres');
    expect(indented?.start).toBe(2);
    const outdented = indentListsInDocument(indented!.body, indented!.start, indented!.end, -1);
    expect(outdented?.body).toBe(body);
  });
});

describe('wikilink and date insertion at the caret', () => {
  it('detects [[ across a multi-line note and inserts the title at the caret', () => {
    const body = 'Ver notas\nAbre [[Gu';
    const cursor = body.length;
    expect(wikilinkQueryAt(body, cursor)).toEqual({ start: body.indexOf('[['), query: 'Gu' });
    const inserted = applyWikilinkAtCursor(body, cursor, 'Guía rápida');
    expect(inserted?.text).toBe('Ver notas\nAbre [[Guía rápida]]');
    expect(inserted?.cursor).toBe('Ver notas\nAbre [[Guía rápida]]'.length);
  });

  it('inserts @YYYY-MM-DD on the current line without touching neighbors', () => {
    const body = '## TODO Revisar @\n- [ ] otra';
    const cursor = body.indexOf('\n');
    expect(dateQueryAt(body, cursor)).toEqual({ start: body.indexOf('@'), query: '' });
    const inserted = applyDueDateAtCursor(body, cursor, '2026-12-21');
    expect(inserted?.text).toBe('## TODO Revisar @2026-12-21 \n- [ ] otra');
    expect(inserted?.cursor).toBe('## TODO Revisar @2026-12-21 '.length);
  });
});

describe('TODO toggle on the current line', () => {
  it('toggles a checkbox or heading TODO and keeps the caret on that line', () => {
    const body = '## TODO Revisar modelo\n- [ ] leche\nkeep';
    const headingCaret = body.indexOf('modelo') + 2;
    const heading = toggleTodoAtOffset(body, headingCaret);
    expect(heading.body.split('\n')[0]).toBe('## DONE Revisar modelo');
    expect(heading.body.split('\n')[1]).toBe('- [ ] leche');
    expect(heading.start).toBe(headingCaret);

    const checkCaret = heading.body.indexOf('leche') + 2;
    const check = toggleTodoAtOffset(heading.body, checkCaret);
    expect(check.body.split('\n')[1]).toBe('- [x] leche');
    expect(check.start).toBe(checkCaret);
  });

  it('adds TODO to a plain heading and shifts a caret that sat in the title', () => {
    const body = '## Revisar modelo\ntexto';
    const caret = body.indexOf('modelo');
    const next = toggleTodoAtOffset(body, caret);
    expect(next.body.split('\n')[0]).toBe('## TODO Revisar modelo');
    expect(next.start).toBe(caret + 'TODO '.length);
  });
});
