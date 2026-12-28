import { phraseTracker } from './phraseTracker';
import { decodeInk } from './ink';
import { paragraphCut, inkChanges } from '../components/live/inlineInk';
import {describe,expect,it,vi} from 'vitest';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {Schema} from '@tiptap/pm/model';
import {history,undo,redo} from '@tiptap/pm/history';
import {schema} from './editorTestSchema';
import {createEditorBuffer} from './editorBuffer';
import {blockLayout,identityPlugin,identifyBlocks,remapFoldedLines} from './blockIds';
import {docToMarkdown,markdownToDoc} from './liveMarkdown';
import {editorSnapshot} from './editorSnapshot';
import {externalBodyTransaction} from './editorSync';
import {moveListItems} from './liveLists';
import {createProjection} from '../useNoteProjection';
import {createNote} from './notes';
import {noteToCloud,cloudToNote,parseCloudNote} from './firestoreMerge';

let nodes=schema.spec.nodes;
nodes.forEach((type,spec)=>{
  if(type!=='text') nodes=nodes.update(type,{...spec,attrs:{...spec.attrs,blockId:{default:null},...(type==='paragraph'?{paragraphIndent:{default:0}}:{})}});
});
const ids=new Schema({nodes,marks:schema.spec.marks});
const doc=(md:string,layout?:string)=>ids.nodeFromJSON(identifyBlocks(markdownToDoc(md),layout));
const sample='# Tema\n\nIgual\n\n- Padre\n  - Hijo $a$\n- Igual\n\n## Otro\n\nTexto';
const setup=(source=sample)=>EditorState.create({doc:doc(source),plugins:[identityPlugin(),history()]});

describe('incremental Markdown',()=>{
  it('restores empty paragraphs between and after blocks without modifying exported Markdown',()=>{
    const layout='p0.~p1.p2.~p3';
    const restored=doc('A\n\nB',layout);
    expect(restored.childCount).toBe(4);
    expect(blockLayout(restored)).toBe(layout);
    expect(docToMarkdown(restored.toJSON())).toBe(docToMarkdown(doc('A\n\nB').toJSON()));
  });
  it('reuses the same snapshot and edits only the active paragraph, even at the end of a long note',()=>{
    let state=setup('# Título\n\n'+Array(1000).fill('Igual').join('\n\n'));
    const project=createEditorBuffer();
    const initial=editorSnapshot(state.doc);
    expect(editorSnapshot(state.doc)).toBe(initial);
    const versions=[];
    const scan=vi.spyOn(state.doc,'descendants');
    blockLayout(state.doc);
    for(let i=0;i<80;i++) {
      const tr=state.tr.insertText('z',state.doc.content.size-1);
      state=state.apply(tr);
      versions.push(project(state.doc,tr));
    }
    expect(scan).toHaveBeenCalledTimes(1);
    scan.mockRestore();
    expect(versions.at(-1)?.body).toEqual(docToMarkdown(state.doc.toJSON()));
    expect(versions[2].body).toBe(initial.markdown.trimEnd()+'zzz\n');
    expect(versions[2].blockIds).toBe(versions[79].blockIds);
  });
  it.each([sample,'# T\n\n- [x] Prueba\n  1. $x$\n  2. [[Enlace]]','> a\n> b','A  \nB\n\n---\n\nFinal'])('agrees with full serialization on changes of target and syntax in %s',source=>{
    let state=setup(source);
    const project=createEditorBuffer();
    for(let i=0;i<50;i++){
      const stops:number[]=[];
      state.doc.descendants((node,pos)=>{if(node.isTextblock)stops.push(pos+node.nodeSize-1);});
      const at=stops[(i>>2)%stops.length];
      const tr=state.tr.insertText(['a',' ','*','ñ'][i%4],at);
      state=state.apply(tr);
      expect(project(state.doc,tr).body).toBe(docToMarkdown(state.doc.toJSON()));
    }
  });
  it('keeps the previous publication immutable while coalescing pending edits',()=>{
    const note=createNote('Tema',[]);
    const original=[note,createNote('Otro',[note])];
    const projection=createProjection(original);
    for(let i=0;i<1000;i++) projection.stage({...note,body:String(i)});
    expect(projection.notesRef.current[0].body).toBe('999');
    expect(original[0]).toBe(note);
    expect(projection.notesRef.current[1]).toBe(original[1]);
    const snapshot=projection.notesRef.current;
    projection.stage({...note,body:'nuevo'});
    expect(snapshot[0].body).toBe('999');
    expect(projection.notesRef.current[0].body).toBe('nuevo');
  });
});

describe('block identity',()=>{
  it('repairs duplicate IDs on paste and retains the new IDs after undo, redo and reload',()=>{
    let state=setup('Uno\n\nDos');
    const original=blockLayout(state.doc);
    state=state.apply(state.tr.insert(state.doc.content.size,state.doc.firstChild!));
    const layout=blockLayout(state.doc);
    expect(new Set(layout.split('.')).size).toBe(3);
    const dispatch=(tr:typeof state.tr)=>{state=state.apply(tr);};
    undo(state,dispatch);
    expect(blockLayout(state.doc)).toBe(original);
    redo(state,dispatch);
    expect(blockLayout(state.doc)).toBe(layout);
    const body=editorSnapshot(state.doc).markdown;
    const note={...createNote('Nota',[],body),blockIds:layout};
    const cloud=noteToCloud(note);
    const restored=cloudToNote(parseCloudNote(note.id,{...cloud})!);
    expect(blockLayout(doc(restored.body,restored.blockIds))).toBe(layout);
    expect(body).toBe('Uno\n\nDos\n\nUno\n');
  });
  it('keeps the cursor and collapsed subtree on their original blocks across a move',()=>{
    const tree=doc('- Duplicado\n  - Hijo\n- Duplicado');
    const pos=3;
    const state=EditorState.create({doc:tree,selection:TextSelection.create(tree,pos+3,pos)});
    let moved=tree;
    expect(moveListItems(state,tr=>{moved=tr.doc;},1)).toBe(true);
    expect(remapFoldedLines(tree,moved,[0])).toEqual([1]);
    const next=externalBodyTransaction(state,moved)!;
    expect(next.selection.$head.parent.attrs.blockId).toBe(state.selection.$head.parent.attrs.blockId);
    expect(next.selection.anchor-next.selection.head).toBe(3);
  });
});

it('restores paragraph indentation including an empty line',()=>{
  const layout='p0:1.~p1:2.p2';
  expect(blockLayout(doc('Uno\n\nDos',layout))).toBe(layout);
});

it('moves the annotation once on a whole paragraph cut and paste, never on copy',()=>{
  let state=setup('Origen\n\nOtro');
  state=state.apply(state.tr.insert(state.doc.content.size,ids.nodes.paragraph.create()));
  const target=state.doc.lastChild!.attrs.blockId;
  const tracker=paragraphCut();
  const raw=JSON.stringify([{over:{id:'p0',x:1,y:1,size:16,span:700},points:[20,30],width:2,color:'#225ac4'}]);
  const cut=state.tr.delete(1,7).setMeta('uiEvent','cut');
  state=state.apply(cut);
  const next=inkChanges(cut.before,state.doc,raw,new Map(),false);
  expect(tracker.apply(cut,state.doc,raw,next)).toBeUndefined();
  const pos=state.doc.content.size-1;
  const paste=state.tr.setSelection(TextSelection.create(state.doc,pos)).insertText('Origen').setMeta('paste',true);
  const restored=tracker.apply(paste,paste.doc,undefined,undefined);
  expect(JSON.parse(restored!)[0].over.id).toBe(target);
  expect(tracker.apply(paste,paste.doc,undefined,undefined)).toBeUndefined();
});

describe('ink ranges in the editor',()=>{
  function example() {
    let state=setup('uno dos tres dos fin');
    let ink:string|undefined=JSON.stringify([{points:[0,0,25,0],width:2,color:'#225ac4',
      over:{id:'p0',x:0,y:0,size:16,span:700,phrase:{key:'a',left:0,right:0,top:0,
        spans:[{id:'p0',from:13,to:16}]}}}]);
    const track=phraseTracker();
    const apply=(tr:typeof state.tr)=>{
      state=state.apply(tr);
      ink=track(tr,state.doc,ink);
      return decodeInk(ink)[0]?.over?.phrase?.spans;
    };
    return {apply,get state(){return state},get spans(){return decodeInk(ink)[0]?.over?.phrase?.spans}};
  }
  it('keeps the second occurrence and excludes insertions at either edge',()=>{
    const e=example();
    expect(e.apply(e.state.tr.insertText('A',14))).toEqual([{id:'p0',from:14,to:17}]);
    expect(e.apply(e.state.tr.insertText('B',18))).toEqual([{id:'p0',from:14,to:17}]);
    expect(e.apply(e.state.tr.insertText('ñ',16))).toEqual([{id:'p0',from:14,to:18}]);
  });
  it('restores the exact range after removing a phrase and redoing the deletion',()=>{
    const e=example();
    expect(e.apply(e.state.tr.delete(14,17))).toBeUndefined();
    undo(e.state,e.apply);
    expect(e.spans).toEqual([{id:'p0',from:13,to:16}]);
    redo(e.state,e.apply);
    expect(e.spans).toBeUndefined();
  });
  it('splits an underline at a hard paragraph boundary and recombines it on undo',()=>{
    const e=example();
    const spans=e.apply(e.state.tr.split(15));
    expect(spans).toEqual([{id:'p0',from:13,to:14},{id:e.state.doc.lastChild!.attrs.blockId,from:0,to:2}]);
    undo(e.state,e.apply);
    expect(e.spans).toEqual([{id:'p0',from:13,to:16}]);
  });
});
