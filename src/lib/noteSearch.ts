import type { Node as ProseNode } from '@tiptap/pm/model';
import { foldSearch } from './search';
import { blockLines, editorSnapshot } from './editorSnapshot';

export interface Match { from:number; to:number; atom?:boolean }

export function noteMatches(doc:ProseNode, query:string):Match[] {
  const key=foldSearch(query.trim().replace(/^#/,''));
  const hits:Match[]=[];
  if (!key) return hits;

  // Adjacent text nodes may differ only by formatting. Search across marks
  // while keeping offsets in ProseMirror's original UTF-16 coordinates.
  function scan(text:string, start:number) {
    const normalized=foldSearch(text);
    let at=normalized.indexOf(key);
    if (at<0) return;
    const offsets:number[]=[];
    if (/[\u0300-\u036f]/.test(text)) {
      for(let i=0;i<text.length;i++) if(!/[\u0300-\u036f]/.test(text[i])) offsets.push(i);
      offsets.push(text.length);
    }
    while(at>=0) {
      hits.push({from:start+(offsets[at]??at),to:start+(offsets[at+key.length]??(at+key.length))});
      at=normalized.indexOf(key,at+key.length);
    }
  }
  function atom(node:ProseNode,pos:number) {
    const fields=node.type.name==='wikiLink' ? ['target','alias','heading'] : ['latex'];
    if(fields.some(field=>foldSearch(node.attrs[field]??'').includes(key)))
      hits.push({from:pos,to:pos+node.nodeSize,atom:true});
  }
  doc.descendants((node,pos)=>{
    if(node.isAtom) { atom(node,pos); return false; }
    if(!node.isTextblock) return;
    let text='',start=pos+1;
    node.forEach((child,offset)=>{
      if(child.isText) text+=child.text;
      else {
        if(text) scan(text,start);
        text='';
        atom(child,pos+1+offset);
        start=pos+1+offset+child.nodeSize;
      }
    });
    if(text) scan(text,start);
    return false;
  });
  return hits;
}

// Open just the headings and parent items containing this result.
export function revealMatch(doc:ProseNode, from:number, folded:number[]) {
  if(!folded.length) return folded;
  const lines=blockLines(doc,editorSnapshot(doc));
  const path=doc.resolve(from);
  const ancestors=new Map<number,number>();
  for(let i=0,pos=0;i<=path.index(0) && i<doc.childCount;i++) {
    const node=doc.child(i);
    if(node.type.name==='heading') {
      const level=Number(node.attrs.level);
      for(const depth of ancestors.keys()) if(depth>=level) ancestors.delete(depth);
      if(i<path.index(0)) ancestors.set(level,pos);
    }
    pos+=node.nodeSize;
  }
  const parents=new Set([...ancestors.values()].map(pos=>lines.get(pos)));
  for(let i=1;i<=path.depth;i++) {
    if(['listItem','taskItem'].includes(path.node(i).type.name) && path.index(i)>0)
      parents.add(lines.get(path.before(i)));
  }
  return folded.filter(line=>!parents.has(line));
}
