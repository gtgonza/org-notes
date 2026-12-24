import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { isInlineEdit } from './editorSnapshot';
import { markdownToDoc, type MdNode } from './liveMarkdown';
import { TAG_RE } from './tags';

// These styles describe the current text, not persistent formatting. An
// imported tag must not keep its previous click target after being renamed.
export function editorDocument(source:string) {
  const doc=markdownToDoc(source);
  function visit(node:MdNode) {
    if(node.marks) node.marks=node.marks.filter(m=>m.type!=='tag' && m.type!=='dueDate');
    node.content?.forEach(visit);
  }
  visit(doc);
  return doc;
}

function tokens(block:ProseNode,start:number) {
  const marks:Decoration[]=[];
  if(block.type.spec.code || block.type.name==='codeBlock') return marks;
  let text='';
  block.forEach(child=>{
    if(child.isText && !child.marks.some(m=>m.type.spec.code || ['code','link'].includes(m.type.name)))
      text+=child.text;
    else text+=child.type.name==='hardBreak'?'\n':'\0'.repeat(child.nodeSize);
  });
  if(text.includes('#')) for(const match of text.matchAll(TAG_RE)) {
    const from=start+match.index+match[1].length;
    marks.push(Decoration.inline(from,from+1+match[2].length,{class:'tag','data-tag':match[2]}));
  }
  if(text.includes('@')) for(const match of text.matchAll(/(^|\s)@(\d{4}-\d{2}-\d{2})\b/g)) {
    const from=start+match.index+match[1].length;
    marks.push(Decoration.inline(from,from+11,{class:'due-inline','data-due':match[2]}));
  }
  return marks;
}

function allTokens(doc:ProseNode) {
  const marks:Decoration[]=[];
  doc.descendants((block,pos)=>{
    if(!block.isTextblock) return;
    for(const mark of tokens(block,pos+1)) marks.push(mark);
    return false;
  });
  return DecorationSet.create(doc,marks);
}

const key=new PluginKey<DecorationSet>('liveTokens');
export function tokenPlugin() {
  return new Plugin({
    key,
    state:{
      init:(_,state)=>allTokens(state.doc),
      apply(tr,previous) {
        if(!tr.docChanged) return previous;
        if(!isInlineEdit(tr)) return allTokens(tr.doc);
        const at=tr.doc.resolve(tr.steps[0].from);
        const mapped=previous.map(tr.mapping,tr.doc);
        return mapped.remove(mapped.find(at.start(),at.end())).add(tr.doc,tokens(at.parent,at.start()));
      },
    },
    props:{decorations:state=>key.getState(state)},
  });
}
