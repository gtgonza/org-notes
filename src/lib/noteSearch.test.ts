import {describe,it,expect} from 'vitest';
import {schema} from './editorTestSchema';
import {markdownToDoc,docToMarkdown} from './liveMarkdown';
import {noteMatches,revealMatch} from './noteSearch';

const parse=(text:string)=>schema.nodeFromJSON(markdownToDoc(text));
describe('note search',()=>{
  it('matches literal punctuation, tags and accents across formatting without altering Markdown',()=>{
    const doc=parse('# Nota\n\n😀 In**ver**sión, inversio\u0301n.\n\n#tarifa [x]+');
    const before=docToMarkdown(doc.toJSON());
    const hits=noteMatches(doc,'INVERSION');
    expect(hits.map(h=>doc.textBetween(h.from,h.to))).toEqual(['Inversión','inversio\u0301n']);
    expect(noteMatches(doc,'#tarifa')).toHaveLength(1);
    expect(noteMatches(doc,'[x]+')).toHaveLength(1);
    expect(noteMatches(doc,'#')).toEqual([]);
    expect(docToMarkdown(doc.toJSON())).toBe(before);
  });
  it('treats links and formulas as single units without joining unrelated text',()=>{
    const doc=parse('antes $x_1$ después [[Sección|Enlace]]');
    for(const term of ['x_1','seccion','Enlace']) expect(noteMatches(doc,term)).toMatchObject([{atom:true}]);
    expect(noteMatches(doc,'antes  despues')).toEqual([]);
  });
  it('reveals only enclosing headings and lists',()=>{
    const doc=parse('# Uno\n\n## Sub\n\n- Padre\n  - Hijo\n\n# Dos\n\nTexto');
    expect(revealMatch(doc,noteMatches(doc,'hijo')[0].from,[0,1,3,6])).toEqual([6]);
    expect(revealMatch(doc,noteMatches(doc,'dos')[0].from,[0,1,3,6])).toEqual([0,1,3,6]);
  });
});
