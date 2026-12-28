import { expect, test } from 'vitest';
import { createNote } from './notes';
import { bottom, colors, decodeInk, hits, inkSvg } from './ink';
import { noteToCloud, parseCloudNote, cloudToNote, notesEqual } from './firestoreMerge';
import { isGhostBlankDraft } from './drafts';
import { noteToMarkdown } from './export';
import { restoreLibrary } from './recovery';

const line={color:colors[0],width:2,points:[10,20,30,40,80,90]};
const ink=JSON.stringify([line]);
const note={...createNote('Nueva nota',[]),ink};

test('ink alone keeps a draft and survives cloud and backup round trips',()=>{
  expect(isGhostBlankDraft(note)).toBe(false);
  const cloud=noteToCloud(note);
  expect(notesEqual({...note,ink:undefined},cloud)).toBe(false);
  expect(cloudToNote(parseCloudNote(note.id,{...cloud})!).ink).toBe(ink);
  expect(cloudToNote(noteToCloud({...note,ink:undefined}),note).ink).toBeUndefined();
  const library={notes:[note],folders:[],words:[],pinnedNotes:[],pinnedFolders:[],sectionColors:{}};
  expect(restoreLibrary(library,library).notes[0].ink).toBe(ink);
  expect(noteToMarkdown(note)).toContain(inkSvg(ink));
});

test('eraser intersects segments and dots, rejects malformed exports',()=>{
  expect(hits(line,55,65)).toBe(true);
  expect(hits(line,100,60)).toBe(false);
  expect(hits({...line,points:[1,2]},2,2)).toBe(true);
  expect(bottom(decodeInk(ink))).toBe(90);
  expect(()=>inkSvg(JSON.stringify([{...line,color:'"><script>'}]))).toThrow();
});
