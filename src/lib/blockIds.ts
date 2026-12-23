import { Extension } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { Plugin, type EditorState } from '@tiptap/pm/state';
import type { MdNode } from './liveMarkdown';
import { isInlineEdit, blockLines, editorSnapshot } from './editorSnapshot';

// IDs are scoped to one note. Keep the sidecar separate from Markdown and HTML
// clipboard imports. Old notes receive deterministic IDs until the first save.
const kinds = new Map(Object.entries({
  paragraph:'p',heading:'h',listItem:'l',taskItem:'t',inlineMath:'i',blockMath:'m',
  codeBlock:'c',blockquote:'q',horizontalRule:'r',bulletList:'b',orderedList:'o',taskList:'s',
}));
const layouts = new WeakMap<ProseNode,string>();
const valid = /^[a-z][0-9a-z_-]{1,40}$/;
function fresh(prefix:string) {
  return prefix + '_' + crypto.randomUUID().replaceAll('-','').slice(0,16);
}

export function identifyBlocks(doc:MdNode, layout?:string): MdNode {
  const ids = typeof layout==='string' ? layout.split('.') : [];
  const used = new Set<string>();
  let index = 0;
  function visit(node:MdNode) {
    const kind = kinds.get(node.type);
    if (kind) {
      const candidate = ids[index]?.replace(/^~/,'');
      const id = candidate?.startsWith(kind) && valid.test(candidate) && !used.has(candidate)
        ? candidate : layout ? fresh(kind) : kind + index.toString(36);
      used.add(id);
      node.attrs = {...node.attrs,blockId:id};
      index++;
    }
    node.content?.forEach(visit);
  }
  // Plain Markdown does not distinguish empty editable paragraphs from
  // spacing. Restore only explicitly recorded top-level empty blocks.
  const children:MdNode[]=[];
  function blanks() {
    while (ids[index]?.startsWith('~p') && valid.test(ids[index].slice(1))) {
      const blank={type:'paragraph'};
      visit(blank);
      children.push(blank);
    }
  }
  const original=doc.content ?? [];
  for(const node of original) {
    if (node.type==='paragraph' && !node.content?.length && ids[index]?.startsWith('~p')) {
      visit(node);
    } else {
      blanks();
      visit(node);
    }
    children.push(node);
  }
  blanks();
  doc.content=children;
  return doc;
}

export function blockLayout(doc:ProseNode) {
  const cached = layouts.get(doc);
  if (cached !== undefined) return cached;
  const ids:string[] = [];
  doc.descendants((n,_pos,parent)=>{
    if (!kinds.has(n.type.name)) return;
    const blank=parent===doc && n.type.name==='paragraph' && !n.content.size;
    ids.push((blank ? '~' : '') + n.attrs.blockId);
  });
  const result = ids.join('.');
  layouts.set(doc,result);
  return result;
}

// Splits, input rules and pasted fragments may create missing or duplicate IDs.
// Keep the surviving node's ID and assign new ones in the same undo event.
function repair(state:EditorState) {
  const used = new Set<string>();
  const tr = state.tr;
  state.doc.descendants((node,pos)=>{
    const kind = kinds.get(node.type.name);
    if (!kind) return;
    let id = node.attrs.blockId as string | null;
    if (!id || !id.startsWith(kind) || used.has(id) || !valid.test(id)) {
      id = fresh(kind);
      tr.setNodeAttribute(pos,'blockId',id);
    }
    used.add(id);
  });
  return tr.docChanged ? tr : null;
}

export function identityPlugin() {
  return new Plugin({
    appendTransaction(transactions,old,state) {
      if (!transactions.some(tr=>tr.docChanged)) return null;
      if (transactions.length===1 && isInlineEdit(transactions[0])) {
        const cached = layouts.get(old.doc);
        if (cached !== undefined) layouts.set(state.doc,cached);
        return null;
      }
      return repair(state);
    },
  });
}

export const BlockIdentity = Extension.create({
  name:'blockIdentity',
  addGlobalAttributes() {
    return [{types:[...kinds.keys()], attributes:{blockId:{
      default:null,keepOnSplit:false,parseHTML:()=>null,
      renderHTML:attrs=>attrs.blockId ? {'data-block-id':attrs.blockId} : {},
    }}}];
  },
  addProseMirrorPlugins(){return [identityPlugin()];},
});

export function remapFoldedLines(oldDoc: ProseNode, nextDoc: ProseNode, lines:number[]) {
  if (!lines.length || oldDoc===nextDoc) return lines;
  const folded=new Set(lines);
  const ids=new Set<string>();
  const anchors=(doc:ProseNode, visit:(id:string,line:number)=>void)=>{
    const byPos=blockLines(doc,editorSnapshot(doc));
    doc.descendants((node,pos)=>{
      const line=byPos.get(pos);
      if (line!=null && node.attrs.blockId && ['heading','listItem','taskItem'].includes(node.type.name))
        visit(node.attrs.blockId,line);
      return !node.isTextblock;
    });
  };
  anchors(oldDoc,(id,line)=>{if(folded.has(line)) ids.add(id);});
  const next:number[]=[];
  anchors(nextDoc,(id,line)=>{if(ids.has(id)) next.push(line);});
  return next.length===lines.length && next.every((line,i)=>line===lines[i]) ? lines : next;
}
