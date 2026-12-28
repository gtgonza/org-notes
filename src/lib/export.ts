import { identifyBlocks } from './blockIds';
import { markdownToDoc, docToMarkdown, type MdNode } from './liveMarkdown';
import { inkGroups, inkSvg } from './ink';
import JSZip from 'jszip';
import type { Note } from '../types';
import { serializeNoteFile } from './frontmatter';
import { liveNotes } from './notes';
import { notePath } from './paths';
import { filenameForSlug } from './slug';

function withInk(note:Note) {
  if (!note.ink) return note.body;
  const groups=inkGroups(note.ink);
  if (groups.size===1 && groups.has('')) return note.body+'\n\n'+inkSvg(note.ink)+'\n';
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
  }
  flush();
  for (const lines of groups.values()) parts.push(inkSvg(JSON.stringify(lines)));
  return parts.join('\n\n')+'\n';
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
