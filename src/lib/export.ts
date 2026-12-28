import { inkSvg } from './ink';
import JSZip from 'jszip';
import type { Note } from '../types';
import { serializeNoteFile } from './frontmatter';
import { liveNotes } from './notes';
import { notePath } from './paths';
import { filenameForSlug } from './slug';

export function noteToMarkdown(note: Note): string {
  return serializeNoteFile(
    { title: note.title, created: note.created, updated: note.updated },
    note.ink ? note.body + "\n\n" + inkSvg(note.ink) + "\n" : note.body,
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
