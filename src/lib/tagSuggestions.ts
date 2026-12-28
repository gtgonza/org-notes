import type { Note } from '../types';
import { foldSearch } from './search';
import { extractTags } from './tags';

// A note version is immutable. Cache only the tags, never the full document.
const cache=new WeakMap<Note,string[]>();
function savedTags(note:Note) {
  const cached=cache.get(note);
  if(cached) return cached;
  const tags=extractTags(note.body).map(match=>match.tag);
  if(note.title.includes('#')) {
    const seen=new Set(tags.map(tag=>tag.toLowerCase()));
    for(const {tag} of extractTags(note.title)) if(!seen.has(tag.toLowerCase())) tags.push(tag);
  }
  cache.set(note,tags);
  return tags;
}

export function tagIndex(notes:Note[],currentId:string,local:string[]) {
  const index=new Map<string,{tag:string;search:string;uses:number}>();
  function add(tag:string) {
    const key=tag.normalize('NFC').toLowerCase();
    const entry=index.get(key);
    if(entry) entry.uses++;
    else index.set(key,{tag,search:foldSearch(key),uses:1});
  }
  local.forEach(add);
  for(const note of notes) {
    if(note.deleted || note.id===currentId) continue;
    savedTags(note).forEach(add);
  }
  return Array.from(index.values()).sort((a,b)=>b.uses-a.uses || a.tag.localeCompare(b.tag,'es'));
}

export function matchingTags(index:ReturnType<typeof tagIndex>,prefix:string) {
  const query=foldSearch(prefix);
  if(!query) return [];
  const matches:string[]=[];
  for(const {tag,search} of index) {
    if(search.startsWith(query) && tag!==prefix) matches.push(tag);
    if(matches.length===6) break;
  }
  return matches;
}
