import { inkDocument } from '../components/live/inlineInk';
import { docToMarkdown, roundTripMarkdown } from './liveMarkdown';
import { inkGroups } from './ink';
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

test('export keeps text between drawings and retains drawings with missing anchors',()=>{
  const ink=JSON.stringify(['p1','p2','p3'].map(anchor=>({...line,anchor})));
  const result=noteToMarkdown({...note,ink,body:'# Inicio\n\nEntre dibujos\n\nFinal',blockIds:'h0.p1.p2'});
  expect(result.match(/<svg |Entre dibujos|Final/g)).toEqual(['<svg ','Entre dibujos','<svg ','Final','<svg ']);
});

test('old sheets migrate once and preserve the next paragraph',()=>{
  const raw=JSON.stringify([{...line,anchor:'p1'}]);
  const layout='h0.p1';
  const migrated=docToMarkdown(inkDocument('# Inicio\n\nTexto',layout,raw));
  expect(migrated).toContain('<!--ink:p1:0-->Texto');
  expect(docToMarkdown(inkDocument(migrated,layout,raw))).toBe(migrated);
  const legacy=docToMarkdown(inkDocument('# Inicio',undefined,ink));
  expect(legacy).toContain('<!--ink::0-->');
});

test('nested drawings retain their indentation and export without internal tokens',()=>{
  const body='# Inicio\n\n- Padre\n  - Hijo<!--ink:s123:2-->Final\n';
  const raw=JSON.stringify([{...line,anchor:'s123'}]);
  expect(roundTripMarkdown(body)).toContain('  - Hijo<!--ink:s123:2-->Final');
  const md=noteToMarkdown({...note,body,ink:raw});
  expect(md).toContain('  - Hijo<svg');
  expect(md).not.toContain('<!--ink:');
});

test('overlays and legacy sheets stay separate',()=>{
  const over={id:'p1',x:0,y:0,size:16,span:600};
  const raw=JSON.stringify([line,{...line,over}]);
  expect(inkGroups(raw).get('')).toEqual([line]);
  expect(noteToMarkdown({...note,ink:raw}).match(/<svg /g)).toHaveLength(2);
  expect(()=>decodeInk(JSON.stringify([{...line,over:{...over,span:0}}]))).toThrow();
});

test('a change of paragraph order or indentation matters even if the text is identical',()=>{
  const original={...note,body:'Igual\n\nIgual',blockIds:'p0.p1'};
  const remote=noteToCloud(original);
  expect(notesEqual({...original,blockIds:'p1.p0'},remote)).toBe(false);
  expect(notesEqual({...original,blockIds:'p0.p1:1'},remote)).toBe(false);
});
