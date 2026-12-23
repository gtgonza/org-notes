import { describe, expect, it } from 'vitest';
import { argumentAt, completions, formulaPair, replaceFormula, unwrapFormula } from './mathWriting';
import { clipboardText, sheetText } from './editorPaste';
import { schema } from './editorTestSchema';
import { markdownToDoc } from './liveMarkdown';

describe('LaTeX editing', () => {
  it.each(['{}','[]','()'])('pairs, wraps, skips and erases %s', pair => {
    expect(formulaPair('ab',0,2,pair[0])).toEqual({text:pair[0]+'ab'+pair[1],start:1,end:3});
    expect(formulaPair(pair,1,1,pair[1])?.start).toBe(2);
    expect(formulaPair(pair,1,1,'Backspace')?.text).toBe('');
    expect(formulaPair('\\',1,1,pair[0])).toBeNull();
  });
  it('keeps text outside the command and skips escaped backslashes', () => {
    const item = completions('a+\\fr+b',5)[0];
    expect(replaceFormula('a+\\fr+b',item.from,5,item.source).text).toBe('a+\\frac{}{}+b');
    expect(completions('\\\\fr',4)).toEqual([]);
  });
  it('skips environment names and lets Shift+Tab return to the previous field', () => {
    const matrix = completions('\\matrix',7)[0].source;
    let cursor = 0;
    const stops = [];
    while (true) {
      const field = argumentAt(matrix,cursor,false);
      if (!field) break;
      cursor = field.start;
      stops.push(cursor);
    }
    expect(stops.length).toBe(4);
    expect(argumentAt(matrix,cursor,true)?.start).toBe(stops[2]);
    expect(argumentAt('\\frac{abc}{x}',12,true)).toMatchObject({start:6,end:9});
  });
  it.each(['$a+b$','$$a+b$$','\\(a+b\\)','\\[a+b\\]'])('unwraps %s once', source => {
    expect(unwrapFormula(source)).toBe('a+b');
  });
});

describe('clipboard', () => {
  it('retains LaTeX and targets when copying to plain text', () => {
    const doc = schema.nodeFromJSON(markdownToDoc('Antes $a+b$ y [[Nota|Alias]]'));
    expect(clipboardText(doc.slice(1,doc.content.size-1))).toBe('Antes $a+b$ y [[Nota|Alias]]');
  });
  it('keeps TSV columns including internal empty cells', () => {
    expect(sheetText('A\tB\tC\r\n12\t\t4,1\r\n','')).toBe('A\tB\tC\n12\t\t4,1');
    expect(sheetText('A\n\t- lista','')).toBeNull();
    expect(sheetText('A\tB\ntexto','')).toBeNull();
  });
});
