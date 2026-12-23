import {createEditorBuffer} from './editorBuffer';
import {it,expect} from 'vitest';
import {EditorState, TextSelection, type Transaction} from '@tiptap/pm/state';
import {history, undo, redo, closeHistory} from '@tiptap/pm/history';
import type {Node} from '@tiptap/pm/model';
import {schema} from './editorTestSchema';
import {editorSnapshot} from './editorSnapshot';
import {docToMarkdown,markdownToDoc} from './liveMarkdown';
import {indentListItems,outdentListItems,moveListItems,enterListItem,joinListForward} from './liveLists';

const parse=(md:string)=>schema.nodeFromJSON(markdownToDoc(md));
function payload(doc:Node) {
  const math:string[]=[];
  doc.descendants(node=>{
    if (node.type.name==='inlineMath' || node.type.name==='blockMath') math.push(node.attrs.latex);
  });
  return JSON.stringify([math.sort(),[...doc.textContent.replace(/\s/g,'')].sort().join('')]);
}

// Each seed is a standalone, reproducible keyboard sequence.
it('preserves data and undo boundaries through 2,000 generated editing sequences',()=>{
  for(let seed=1;seed<=2000;seed++) {
    let r=seed;
    const random=(n:number)=>{ r=(Math.imul(1664525,r)+1013904223)>>>0; return Math.floor((r/4294967296)*n); };
    const marker=['- ','1. ','- [ ] '][seed%3];
    let state=EditorState.create({doc:parse('# Nota\n\n'+['A $a$','B','C $c$','D'].map(s=>marker+s).join('\n')),plugins:[history()]});
    const project=createEditorBuffer();
    const dispatch=(tr:Transaction)=>{
      state=state.apply(tr);
      if(tr.docChanged && project(state.doc,tr).body!==docToMarkdown(state.doc.toJSON()))
        throw Error('incremental Markdown mismatch');
    };
    for(let step=0;step<12;step++){
      const positions:number[]=[];
      state.doc.descendants((n,pos)=>{if(n.type.name==='paragraph')positions.push(pos+1+n.content.size);});
      const at=positions[random(positions.length)];
      const op=random(10);
      const anchor=op<3 && random(3)===0 ? positions[random(positions.length)] : at;
      dispatch(closeHistory(state.tr.setSelection(TextSelection.create(state.doc,anchor,at))));
      const before=state;
      try {
        switch(op){
          case 0: indentListItems(state,dispatch); break;
          case 1: outdentListItems(state,dispatch); break;
          case 2: moveListItems(state,dispatch,random(2)?1:-1); break;
          case 3: enterListItem(state,dispatch); break;
          case 4: joinListForward(state,dispatch); break;
          case 5: dispatch(state.tr.replaceSelectionWith(schema.nodes.inlineMath.create({latex:'x_'+step}))); break;
          case 6: if(state.selection.$from.nodeBefore?.isText)dispatch(state.tr.delete(at-1,at)); break;
          case 7: dispatch(state.tr.replaceSelectionWith(parse('- P $p$\n- Q').firstChild!,false));break;
          default: dispatch(state.tr.insertText(random(2)?'ñ':'Z'));
        }
        state.doc.check();
        const {selection,doc}=state;
        if(!selection.$anchor.parent.inlineContent || !selection.$head.parent.inlineContent) throw Error('cursor outside text');
        if(op<=4 && payload(before.doc)!==payload(doc)) throw Error('lost data');
        const md=editorSnapshot(doc).markdown;
        if(md!==docToMarkdown(doc.toJSON())) throw Error('stale snapshot');
        const next=parse(md);
        next.check();
        if(payload(next)!==payload(doc)) throw Error('round trip: '+md+' => '+docToMarkdown(next.toJSON()));
        if(before.doc!==doc){
          if(!undo(state,dispatch) || !state.doc.eq(before.doc) || !state.selection.eq(before.selection)) throw Error('undo');
          if(!redo(state,dispatch) || !state.doc.eq(doc) || !state.selection.eq(selection)) throw Error('redo');
        }
      } catch (e) {throw Error('seed '+seed+' step '+step+' op '+op+' '+e);}
    }
  }
},90000);

it('imports a large collection with accents, formulas, lists and repeated labels',()=>{
  for(let i=0;i<2500;i++) {
    const source='# Tema '+i+'\n\n- Año $x_'+i+'$\n  - [[Índice]]\n\n$$\na+b\n$$';
    const doc=parse(source);
    expect(parse(editorSnapshot(doc).markdown).eq(doc)).toBe(true);
  }
},30000);
