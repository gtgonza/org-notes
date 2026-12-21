import JSZip from 'jszip';
import type { Note } from '../types';
import { serializeNoteFile } from './frontmatter';
import { filenameForSlug } from './slug';
import { liveNotes } from './notes';

export function noteToMarkdown(note: Note): string {
  return serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    note.body,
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

export async function exportAllZip(notes: Note[]): Promise<void> {
  const zip = new JSZip();
  for (const note of liveNotes(notes)) {
    zip.file(filenameForSlug(note.slug), noteToMarkdown(note));
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(blob, 'org-notes.zip');
}
