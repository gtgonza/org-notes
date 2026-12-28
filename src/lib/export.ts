import { identifyBlocks } from './blockIds';
import { markdownToDoc, docToMarkdown, type MdNode } from './liveMarkdown';
import { decodeInk, inkGroups, inkSvg, type Stroke } from './ink';
import JSZip from 'jszip';
import type { Note } from '../types';
import { serializeNoteFile } from './frontmatter';
import { liveNotes } from './notes';
import { notePath } from './paths';
import { filenameForSlug } from './slug';

function withInk(note:Note) {
  if (!note.ink) return note.body;
  const groups=inkGroups(note.ink);
  const embedded=new Map<string,string>();
  for (const [token,key] of note.body.matchAll(/<!--ink:([a-z0-9_-]*):[0-6]-->/g)) {
    const lines=groups.get(key);
    if (lines) embedded.set(token,inkSvg(JSON.stringify(lines)));
  }
  for (const key of embedded.keys()) groups.delete(key.split(':')[1]);
  function render(text:string) {
    return text.replace(/<!--ink:([a-z0-9_-]*):[0-6]-->/g,token=>embedded.get(token)??'');
  }
  const overlays=new Map<string,Stroke[]>();
  for (const line of decodeInk(note.ink)) {
    if (!line.over) continue;
    const id=line.over.id;
    if (!overlays.has(id)) overlays.set(id,[]);
    overlays.get(id)!.push(line);
  }
  // Markdown readers do not share the editor's layout. Preserve annotations
  // as a separate illustration next to the paragraph they belong to.
  function illustration(lines:Stroke[]) {
    let top=Infinity;
    for (const s of lines) for (let i=1;i<s.points.length;i+=2) top=Math.min(top,s.points[i]);
    return inkSvg(JSON.stringify(lines.map(s=>({...s,points:s.points.map((n,i)=>
      i%2?n-top+18:n*1000/s.over!.span)}))));
  }
  if (!overlays.size && !groups.size) return render(note.body);
  if (!embedded.size && !overlays.size && groups.size===1 && groups.has('')) return note.body+'\n\n'+inkSvg(note.ink)+'\n';
  const blocks=identifyBlocks(markdownToDoc(note.body),note.blockIds).content??[];
  const parts:string[]=[];
  let content:MdNode[]=[];
  function flush() {
    const text=docToMarkdown({type:'doc',content}).trimEnd();
    if (text) parts.push(text);
    content=[];
  }
  for (const node of blocks) {
    const id=String(node.attrs?.blockId);
    const lines=groups.get(id);
    if (lines) {
      flush();
      parts.push(inkSvg(JSON.stringify(lines)));
      groups.delete(id);
    }
    content.push(node);
    const marks=overlays.get(id);
    if (marks) {
      flush();
      parts.push(illustration(marks));
      overlays.delete(id);
    }
  }
  flush();
  for (const lines of overlays.values()) parts.push(illustration(lines));
  for (const lines of groups.values()) parts.push(inkSvg(JSON.stringify(lines)));
  return render(parts.join('\n\n'))+'\n';
}

export function noteToMarkdown(note: Note): string {
  return serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    withInk(note),
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportNoteMarkdown(note: Note): void {
  downloadBlob(new Blob([noteToMarkdown(note)], { type: 'text/markdown;charset=utf-8' }), filenameForSlug(note.slug));
}

export function zipEntriesForNotes(notes: Note[]): { path: string; content: string }[] {
  return liveNotes(notes).map((note) => ({
    path: notePath(note),
    content: noteToMarkdown(note),
  }));
}

export async function exportAllZip(notes: Note[]): Promise<void> {
  const zip = new JSZip();
  for (const entry of zipEntriesForNotes(notes)) {
    zip.file(entry.path, entry.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, 'org-notes.zip');
}
