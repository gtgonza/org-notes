import type {Node as ProseNode} from '@tiptap/pm/model';
import { isIsoDate } from './dates';

const datePattern=/(?<![\p{L}\d])(?:(\d{4}-\d\d-\d\d)|(\d{1,2})([/-])(\d{1,2})\3(\d{4}))(?![\p{L}\d])/gu;

export function datesInText(text:string) {
  const result:string[]=[];
  for(const m of text.matchAll(datePattern)) {
    const iso=m[1] || [m[5],m[4].padStart(2,'0'),m[2].padStart(2,'0')].join('-');
    if(isIsoDate(iso)) result.push(iso);
  }
  return result;
}

// Cache dates per immutable block. Only consult the document when @ opens.
const cached=new WeakMap<ProseNode,string[]>();
export function noteDates(doc:ProseNode,history:string[]) {
  const present=new Set<string>();
  doc.descendants(block=>{
    if(!block.isTextblock) return;
    if(block.type.spec.code || block.type.name==='codeBlock') return false;
    let values=cached.get(block);
    if(!values) {
      let text='';
      block.forEach(child=>{
        text+=child.isText && !child.marks.some(m=>m.type.name==='code') ? child.text : '\0';
      });
      values=datesInText(text);
      cached.set(block,values);
    }
    for(const iso of values) {
      present.delete(iso);
      present.add(iso);
    }
    return false;
  });
  const recent=history.filter(iso=>present.has(iso));
  return [...new Set([...recent,...Array.from(present).reverse()])].slice(0,3);
}

export function dateHistory(noteKey:string) {
  const key='org-notes:recent-dates:'+noteKey;
  let history:string[]=[];
  try {
    const saved=JSON.parse(localStorage.getItem(key)??'[]');
    if(Array.isArray(saved)) history=saved.filter(iso=>typeof iso==='string' && isIsoDate(iso)).slice(0,3);
  } catch { /* Storage can be disabled. */ }
  return {
    options:(doc:ProseNode)=>noteDates(doc,history),
    remember(iso:string) {
      if(!isIsoDate(iso) || history[0]===iso) return;
      history=[iso,...history.filter(d=>d!==iso)].slice(0,3);
      try {localStorage.setItem(key,JSON.stringify(history));} catch { /* Keep session order. */ }
    },
  };
}
