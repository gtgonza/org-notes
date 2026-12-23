import {describe,expect,it} from 'vitest';
import {compareLines,decodeBackup,encodeBackup,inTrash,restoreLibrary,type Library} from './recovery';
import {createNote} from './notes';
import {createFolder} from './folders';

const original=createNote('Prueba',[],'# Prueba\n\n- $x²$\n  - Año','Tareas');
const lib:Library={notes:[original],folders:[createFolder('Tareas',[])],words:['ejemplo'],
  pinnedNotes:[original.id],pinnedFolders:['Tareas'],sectionColors:{Tareas:'blue'}};

describe('recovery',()=>{
  it('preserves formulas, metadata and folders and detects modified content',async()=>{
    const file=await encodeBackup(lib);
    expect(await decodeBackup(file)).toEqual(lib);
    await expect(decodeBackup(file.replace('Año','Otro'))).rejects.toThrow(/dañado/);
    await expect(decodeBackup(file.slice(0,-1))).rejects.toThrow(/JSON/);
    await expect(decodeBackup(file.replace('org-notes/1','org-notes/2'))).rejects.toThrow(/incompatible/);
  });
  it('rejects duplicate keys, unsafe paths and incomplete records',async()=>{
    await expect(encodeBackup({...lib,notes:[original,original]})).rejects.toThrow();
    await expect(encodeBackup({...lib,folders:[...lib.folders,...lib.folders]})).rejects.toThrow();
    for(const patch of [{folder:'../x'},{updated:'no'},{title:12},{id:'abc/def'},{body:null}])
      await expect(encodeBackup({...lib,notes:[{...original,...patch}]} as Library)).rejects.toThrow();
  });
  it('restores content without reviving extra cloud notes and folders on sync',()=>{
    const later=createNote('Nueva',[original]);
    const after=restoreLibrary({...lib,notes:[later,{...original,deleted:true}],folders:[createFolder('Otra',[])]},lib);
    expect(after.notes.find(n=>n.id===later.id)).toMatchObject({deleted:true,dirty:true});
    expect(after.notes.find(n=>n.id===original.id)).toMatchObject({deleted:false,dirty:true,body:original.body});
    expect(after.folders.find(f=>f.path==='Otra')?.deleted).toBe(true);
    expect(after.folders.find(f=>f.path==='Tareas')?.deleted).toBe(false);
    expect(after.words).toEqual(lib.words);
    expect(original.deleted).toBe(false);
  });
  it('keeps the inclusive trash boundary and allows unlimited recovery',()=>{
    const deleted={...original,deleted:true};
    const end=Date.parse(original.updated)+30*86400000;
    expect(inTrash(deleted,30,end)).toBe(true);
    expect(inTrash(deleted,30,end+1)).toBe(false);
    expect(inTrash(deleted,0,end+1)).toBe(true);
    expect(inTrash(original,0,end)).toBe(false);
  });
  it('reconstructs both documents from highlighted line differences',()=>{
    for(let i=0;i<200;i++){
      const lines=(offset:number)=>Array.from({length:(i*offset)%71},(_,j)=>String((j*offset+i)%7)).join('\n');
      const a=lines(3),b=lines(5);
      const diff=compareLines(a,b);
      expect(diff.filter(x=>x.kind!=='added').map(x=>x.text).join('\n')).toBe(a);
      expect(diff.filter(x=>x.kind!=='removed').map(x=>x.text).join('\n')).toBe(b);
    }
  });
});
