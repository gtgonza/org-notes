import {describe,expect,it} from 'vitest';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {history,undo,redo} from '@tiptap/pm/history';
import {schema} from './editorTestSchema';
import {editorDocument,tokenPlugin} from './liveTokens';
import {taskInput} from './taskInput';
import {docToMarkdown} from './liveMarkdown';
import {datesInText,noteDates} from './recentDates';
import {filterDateShortcuts} from './dates';
import {extractTags} from './tags';

const parse=(text:string)=>schema.nodeFromJSON(editorDocument(text));
function atMarker(source:string){
  const doc=parse(source);
  let at=0;
  doc.descendants((n,pos)=>{if(n.isText && n.text?.startsWith('[ ')) at=pos+2;});
  return EditorState.create({doc,selection:TextSelection.create(doc,at),plugins:[history()]});
}
describe('live task shortcuts',()=>{
  it('splits only the target bullet and keeps children, adjacent siblings, math, caret and history',()=>{
    const initial=atMarker('- Primero\n- [ Pendiente $x$\n  - Subtarea\n- Final');
    const converted=taskInput(initial,'] ')!;
    let state=initial.apply(converted.tr);
    state.doc.check();
    expect(state.selection.$from.parentOffset).toBe(0);
    expect(state.selection.$from.node(-1).type.name).toBe('taskItem');
    expect(docToMarkdown(state.doc.toJSON())).toBe('- Primero\n- [ ] Pendiente $x$\n  - Subtarea\n- Final\n');
    expect(undo(state,tr=>{state=state.apply(tr);})).toBe(true);
    expect(state.doc.eq(initial.doc)).toBe(true);
    expect(redo(state,tr=>{state=state.apply(tr);})).toBe(true);
    expect(state.doc.eq(converted.tr.doc)).toBe(true);
  });
  it('handles nested bullets without affecting a numbered parent',()=>{
    const initial=atMarker('1. Uno\n  - [ Hijo\n2. Dos');
    const changed=taskInput(initial,'] ')!;
    expect(docToMarkdown(changed.tr.doc.toJSON())).toBe('1. Uno\n  - [ ] Hijo\n2. Dos\n');
  });
  it('leaves code, ordinary paragraphs and numbered items alone',()=>{
    for(const md of ['[ texto','1. [ texto','- `[ texto`']) expect(taskInput(atMarker(md),'] ')).toBeNull();
  });
});
describe('inline tokens',()=>{
  it('recognizes line-start tags independently of heading syntax',()=>{
    expect(extractTags('#perjuicios\n# Título #año/2027\n# #ventas\n`#ignorar` casa#no').map(t=>t.tag))
      .toEqual(['perjuicios','año/2027','ventas']);
  });
  it('discards stale tag targets on deletion and skips code, links and math',()=>{
    const plugin=tokenPlugin();
    let state=EditorState.create({doc:parse('#ventas\n\n`#code` [#link](https://example.org) $x$ @2040-05-04'),plugins:[plugin]});
    const spans=()=>plugin.getState(state)!.find().map(d=>state.doc.textBetween(d.from,d.to));
    expect(spans()).toEqual(['#ventas','@2040-05-04']);
    state=state.apply(state.tr.delete(1,2));
    expect(spans()).toEqual(['@2040-05-04']);
  });
});
describe('recent dates',()=>{
  it('validates calendar dates and local and ISO forms',()=>{
    expect(datesInText('@2040-02-29 3/5/2040 12-10-2040 31/04/2040 2041-02-29')).toEqual(['2040-02-29','2040-05-03','2040-10-12']);
  });
  it('prioritizes dates still present, ignores code and avoids duplicate shortcuts',()=>{
    const doc=parse('2040-01-01 2040-01-03 2040-01-04 2040-01-05 `2040-10-12`');
    const dates=noteDates(doc,['2040-09-09','2040-01-01']);
    expect(dates).toEqual(['2040-01-01','2040-01-05','2040-01-04']);
    expect(filterDateShortcuts('', '2040-01-01',dates).filter(d=>d.iso==='2040-01-01')).toHaveLength(1);
  });
});
