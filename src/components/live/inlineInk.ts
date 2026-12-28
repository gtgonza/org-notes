import { Node, type Editor } from '@tiptap/core';
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { identifyBlocks } from '../../lib/blockIds';
import { inkGroups, inkSvg, decodeInk, type Stroke } from '../../lib/ink';
import { editorDocument } from '../../lib/liveTokens';
import type { MdNode } from '../../lib/liveMarkdown';

function keys(doc:ProseNode) {
  const sheets=new Set<string>(), blocks=new Set<string>(), empty=new Set<string>();
  doc.descendants(n=>{
    if (n.type.name==='inkSheet') sheets.add(n.attrs.key);
    if (n.attrs.blockId) blocks.add(n.attrs.blockId);
    if (n.isTextblock && !n.content.size) empty.add(n.attrs.blockId);
  });
  return {sheets,blocks,empty};
}

export function moveInkWithText(tr:Transaction,raw?:string) {
  if (!raw?.includes('"over"')) return raw;
  let lines:Stroke[];
  try { lines=decodeInk(raw) } catch {return raw}
  let changed=false;
  const start=tr.doc.resolve(tr.selection.from);
  if (!start.depth) return raw;
  const id=start.parent.attrs.blockId;
  const base=start.before();
  for (const line of lines) {
    const a=line.over;
    if (!a || a.phrase || a.pin!==undefined || a.id!==id || a.offset===undefined) continue;
    const next=tr.mapping.map(base+a.offset)-base;
    if (next!==a.offset) {
      a.offset=next;
      changed=true;
    }
  }
  return changed?JSON.stringify(lines):raw;
}

// Only move annotations on a whole-paragraph cut followed by a paste into
// an empty paragraph in this editor. Never place note data on the clipboard.
export function paragraphCut() {
  let pending:{text:string;marks:Stroke[]}|undefined;
  function clear() { pending=undefined }
  function apply(tr:Transaction,after:ProseNode,original:string|undefined,raw?:string) {
    if (tr.getMeta('uiEvent')==='cut') {
      clear();
      if (!original || original===raw) return raw;
      const next=keys(after);
      const deleted:ProseNode[]=[];
      tr.before.descendants(node=>{
        const id=node.attrs.blockId;
        if (node.isTextblock && node.textContent && (next.empty.has(id) || !next.blocks.has(id))) deleted.push(node);
      });
      if (deleted.length===1) {
        const node=deleted[0];
        const marks=decodeInk(original).filter(s=>s.over?.id===node.attrs.blockId);
        if (marks.length) pending={text:node.textContent,marks};
      }
    } else if (pending && tr.getMeta('paste')) {
      const cut=pending;
      clear();
      const target=after.resolve(tr.selection.from).parent;
      if (target.type.name!=='paragraph' || target.textContent!==cut.text) return raw;
      const id=target.attrs.blockId;
      let empty=false;
      tr.before.descendants(n=>{if(n.attrs.blockId===id && !n.content.size) empty=true});
      if (!empty) return raw;
      const lines=decodeInk(raw);
      if (lines.some(line=>line.over?.id===id)) return raw;
      for (const line of cut.marks) {
        const over=line.over!;
        if (over.phrase) over.phrase.spans=over.phrase.spans.map(s=>({...s,id}));
        over.id=id;
        lines.push(line);
      }
      return JSON.stringify(lines);
    }
    return raw;
  }
  return {clear,apply};
}

// Keep deleted data only in the editor's undo session, never in the active
// note. A restored node brings its strokes back along with its text.
export function inkChanges(before:ProseNode, after:ProseNode, raw:string|undefined, undo:Map<string,Stroke[]>, history:boolean) {
  if (!raw && !undo.size) return raw;
  const old=keys(before), next=keys(after);
  const removed=new Map<string,Stroke[]>();
  let lines:Stroke[];
  try {lines=decodeInk(raw)} catch {return raw}
  const kept=lines.filter(s=>{
    const id=s.over?.id??s.anchor??'';
    const type=s.over?'blocks':'sheets';
    const cleared=s.over && next.empty.has(id) && !old.empty.has(id);
    if (!old[type].has(id) || (next[type].has(id) && !cleared)) return true;
    const k=type+':'+id;
    if (!removed.has(k)) removed.set(k,[]);
    removed.get(k)!.push(s);
    return false;
  });
  for (const [k,v] of removed) undo.set(k,v);
  for (const type of ['blocks','sheets'] as const) for (const id of next[type]) {
    const k=type+':'+id;
    const restored=type==='blocks' && old.empty.has(id) && !next.empty.has(id);
    if (history && (!old[type].has(id) || restored) && undo.has(k)) {
      kept.push(...undo.get(k)!);
      undo.delete(k);
    }
  }
  if (!removed.size && kept.length===lines.length) return raw;
  return kept.length?JSON.stringify(kept):undefined;
}

// Upgrade old paragraph-bound sheets in memory. The first actual edit saves
// their position as an inline atom, including sheets from before block IDs.
export function inkDocument(body:string,layout?:string,raw?:string) {
  const doc=identifyBlocks(editorDocument(body),layout);
  if (!raw) return doc;
  let groups:ReturnType<typeof inkGroups>;
  try {groups=inkGroups(raw)} catch {return doc}
  function visit(n:MdNode) {
    if (n.type==='inkSheet') groups.delete(String(n.attrs?.key??''));
    n.content?.forEach(visit);
  }
  visit(doc);
  for (const key of groups.keys()) {
    const atom={type:'inkSheet',attrs:{key,indent:0}};
    const nodes=doc.content!;
    const i=nodes.findIndex(n=>n.attrs?.blockId===key);
    const target=nodes[i];
    if (target?.type==='paragraph') target.content=[atom,...(target.content??[])];
    else nodes.splice(i<0?nodes.length:i,0,{type:'paragraph',attrs:{blockId:'p_sheet'+nodes.length},content:[atom]});
  }
  return doc;
}

export function inlineInk(read:()=>string|undefined, edit:(key:string)=>void) {
  return Node.create({
    name:'inkSheet',inline:true,group:'inline',atom:true,selectable:true,
    addAttributes(){return {key:{default:''},indent:{default:0}}},
    renderHTML(){return ['span',{'data-ink-sheet':''},'Dibujo']},
    addNodeView(){
      return ({node,editor,getPos,view})=>{
        const dom=document.createElement('span');
        dom.contentEditable='false';
        dom.className='ink-atom';
        dom.style.setProperty('--ink-indent',String(node.attrs.indent));
        const button=document.createElement('button');
        button.type='button';
        button.className='inline-ink';
        button.setAttribute('aria-label','Editar escritura a mano');
        const image=document.createElement('img');
        image.alt='Escritura a mano';
        image.draggable=false;
        button.append(image);
        button.onclick=()=>edit(node.attrs.key);
        dom.append(button);
        const controls=document.createElement('span');
        controls.className='ink-actions';
        for (const [label,text,delta] of [['Reducir sangría','←',-1],['Aumentar sangría','→',1],['Eliminar dibujo','×',0]] as const) {
          const b=document.createElement('button');
          b.type='button';
          b.title=label;
          b.setAttribute('aria-label',label);
          b.textContent=text;
          b.disabled=delta<0 && !node.attrs.indent || delta>0 && node.attrs.indent>=6;
          b.onclick=()=>{
            const pos=getPos();
            if (pos==null) return;
            const tr=editor.state.tr;
            if (!delta) tr.delete(pos,pos+1);
            else tr.setNodeMarkup(pos,undefined,{...node.attrs,indent:node.attrs.indent+delta});
            editor.view.dispatch(tr);
            editor.view.focus();
          };
          controls.append(b);
        }
        dom.append(controls);
        const refresh=()=>{
          try {
            const lines=inkGroups(read()).get(node.attrs.key);
            if (lines) image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(inkSvg(JSON.stringify(lines)));
            else image.removeAttribute('src');
          } catch {image.alt='No se pudo leer el dibujo'}
        };
        refresh();
        const root=view.dom;
        root.addEventListener('ink-refresh',refresh);
        return {dom,stopEvent:e=>e.type!=='keydown',ignoreMutation:()=>true,
          destroy:()=>root.removeEventListener('ink-refresh',refresh)};
      };
    },
  });
}

export function sheetKey(editor:Editor,key:string,shift:boolean) {
  const {state,view}=editor;
  const {selection:s,tr}=state;
  const selected=s instanceof NodeSelection && s.node.type.name==='inkSheet';
  const back=key==='Backspace';
  if (key==='Tab' && selected) {
    const attrs=s.node.attrs;
    tr.setNodeMarkup(s.from,undefined,{...attrs,indent:Math.min(6,Math.max(0,attrs.indent+(shift?-1:1)))});
    view.dispatch(tr.setSelection(NodeSelection.create(tr.doc,s.from)));
    return true;
  }
  if (!back && key!=='Delete') return false;
  if (selected) {view.dispatch(tr.deleteSelection());return true}
  if (!s.empty || (back?s.$from.nodeBefore:s.$from.nodeAfter)?.type.name!=='inkSheet') return false;
  const pos=s.from-(back?1:0);
  view.dispatch(tr.delete(pos,pos+1));
  return true;
}

export function placeInk(editor:Editor) {
  const {state,view}=editor;
  const {selection:{$from},tr}=state;
  const key='s'+crypto.randomUUID().replaceAll('-','');
  const sheet=state.schema.nodes.inkSheet.create({key,indent:0});
  let pos=$from.pos;
  if ($from.parent.type.name==='paragraph') {
    tr.insert(pos,sheet);
  } else {
    pos=$from.depth?$from.after(1):pos;
    tr.insert(pos,state.schema.nodes.paragraph.create(null,sheet));
    pos++;
  }
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc,pos+1)));
  return key;
}
