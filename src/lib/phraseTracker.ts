import { isInlineEdit } from './editorSnapshot';
import type { Node as ProseNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { decodeInk, type InkSpan, type Stroke } from './ink';

type Block={node:ProseNode;pos:number};
function blocks(doc:ProseNode) {
  const result=new Map<string,Block>();
  doc.descendants((node,pos)=>{
    if (!node.isTextblock) return;
    result.set(node.attrs.blockId,{node,pos});
    return false;
  });
  return result;
}

// Whole lists can be moved by replacing them. Preserve offsets in identical
// blocks before considering the step maps, which see that as a deletion.
function mapSpan(s:InkSpan,old:Map<string,Block>,now:Map<string,Block>,tr:Transaction,doc:ProseNode) {
  const source=old.get(s.id), target=now.get(s.id);
  if (!source || target?.node.content.eq(source.node.content)) return [s];
  const start=source.pos+1;
  // Insertions right before or after the phrase must not extend the mark.
  const from=tr.mapping.map(start+s.from,1), to=tr.mapping.map(start+s.to,-1);
  if (to<=from || to>doc.content.size) return [];
  const result:InkSpan[]=[];
  doc.nodesBetween(from,to,(node,pos)=>{
    if (!node.isTextblock) return;
    const lo=Math.max(0,from-pos-1), hi=Math.min(node.content.size,to-pos-1);
    if (lo<hi) result.push({id:node.attrs.blockId,from:lo,to:hi});
    return false;
  });
  return result;
}

// A deleted range has no inverse position. Keep the pre-edit block and only
// the affected strokes for editor undo, never a global phrase-text lookup.
export function phraseTracker() {
  const lost:{node:ProseNode;stroke:Stroke}[]=[];
  return (tr:Transaction,doc:ProseNode,raw?:string)=>{
    const history=isHistoryTransaction(tr);
    if (!raw?.includes('"over"') && !(history && lost.length)) return raw;
    if (!raw?.includes('"phrase"') && !raw?.includes('"pin"') && !(history && lost.length) && isInlineEdit(tr)) return raw;
    let lines:Stroke[];
    try {lines=decodeInk(raw)} catch {return raw}
    const old=blocks(tr.before), now=blocks(doc);
    let changed=false;
    const restored=new Map<string,Stroke>();
    if (history) {
      for (let i=lost.length-1;i>=0;i--) {
        const {node,stroke}=lost[i];
        const id=node.attrs.blockId;
        if (now.get(id)?.node.content.eq(node.content) && !old.get(id)?.node.content.eq(node.content)) {
          restored.set(stroke.over!.phrase!.key,stroke);
          lost.splice(i,1);
          changed=true;
        }
      }
    }
    const result:Stroke[]=[];
    for (const line of lines) {
      const a=line.over, phrase=a?.phrase;
      if (!a) { result.push(line); continue }
      if (!phrase) {
        // A join removes the second block ID but preserves its text. Carry
        // margin drawings along with the old first character through undo.
        const source=old.get(a.id);
        if (source && (!now.has(a.id) || a.pin!==undefined)) {
          const start=source.pos+1+(a.pin??0);
          const mapped=tr.mapping.mapResult(start,1);
          if (!mapped.deleted && mapped.pos<=doc.content.size) {
            const to=doc.resolve(mapped.pos);
            if (to.parent.isTextblock && to.parent.attrs.blockId &&
                (to.parent.attrs.blockId!==a.id || to.parentOffset!==a.pin)) {
              a.id=to.parent.attrs.blockId;
              a.pin=to.parentOffset;
              if (a.offset!==undefined) a.offset=tr.mapping.map(source.pos+a.offset)-to.before();
              changed=true;
            }
          }
        }
        result.push(line);
        continue;
      }
      if (restored.has(phrase.key)) continue;
      const spans:InkSpan[]=[];
      for (const oldSpan of phrase.spans) {
        for (const s of mapSpan(oldSpan,old,now,tr,doc)) {
          const prev=spans.at(-1);
          if (prev && prev.id===s.id && prev.to===s.from) prev.to=s.to;
          else spans.push({...s});
        }
      }
      if (JSON.stringify(spans)===JSON.stringify(phrase.spans)) {result.push(line);continue}
      // The regular block history handles clearing/removing an entire block.
      if (!spans.length && !now.get(a.id)?.node.content.size) {result.push(line);continue}
      const length=(v:InkSpan[])=>v.reduce((n,s)=>n+s.to-s.from,0);
      const prior=old.get(a.id);
      if (prior && length(spans)<length(phrase.spans)) {
        lost.push({node:prior.node,stroke:line});
        if (lost.length>250) lost.shift();
      }
      changed=true;
      if (spans.length) result.push({...line,over:{...a,id:spans[0].id,phrase:{...phrase,spans}}});
    }
    result.push(...Array.from(restored.values()).reverse());
    return !changed?raw:result.length?JSON.stringify(result):undefined;
  };
}
