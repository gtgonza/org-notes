import {describe,it,expect} from 'vitest';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {schema} from './editorTestSchema';
import {editorDocument,tagAtCursor,tokenPlugin} from './liveTokens';
import {tagIndex,matchingTags} from './tagSuggestions';
import {createNote} from './notes';

function query(text:string) {
  const doc=schema.nodeFromJSON(editorDocument(text));
  return tagAtCursor(EditorState.create({doc,plugins:[tokenPlugin()],
    selection:TextSelection.create(doc,doc.content.size-1)}));
}

describe('tag suggestions',()=>{
  it('uses real tag boundaries and leaves heading markers, links and code alone',()=>{
    for(const text of ['#','# Título','## Presupuesto','###','##per','valor#per','[[Nota #per','`#per`','[#per](https://example.org)'])
      expect(query(text),text).toBeUndefined();
    expect(query('#per')?.prefix).toBe('per');
    expect(query('Texto (#área/fin')?.prefix).toBe('área/fin');
    expect(query('#perjuicios y #per')?.others()).toEqual(['perjuicios']);
  });
  it('ignores deleted notes, code, math, anchors and stale text from the active note',()=>{
    const source=createNote('Origen',[],'# Título\n\n#perjuicios #peritaje #PERJUICIOS #Inversión\n\n`#perdido` $x + #peso$ [[#periodo]] [#pesa](https://example.org)');
    const trash={...createNote('Papelera',[],'#perro'),deleted:true};
    const active=createNote('Activa',[],'#pequeño');
    const index=tagIndex([source,trash,active],active.id,['personal']);
    expect(matchingTags(index,'pe')).toEqual(['perjuicios','peritaje','personal']);
    expect(matchingTags(index,'inversion')).toEqual(['Inversión']);
    expect(matchingTags(index,'perjuicios')).toEqual([]);
    expect(matchingTags(index,'')).toEqual([]);
  });
  it('limits the list, reuses unchanged note versions and refreshes edits',()=>{
    const data=createNote('Datos',[],'#proyecto');
    let reads=0;
    const note={...data,get body(){reads++;return data.body;}};
    const local=Array.from({length:12},(_,i)=>'tema/'+i);
    expect(matchingTags(tagIndex([note],'other',local),'tema/')).toHaveLength(6);
    expect(matchingTags(tagIndex([note],'other',[]),'pro')).toEqual(['proyecto']);
    expect(reads).toBe(1);
    expect(matchingTags(tagIndex([{...data,body:'#presupuesto'}],'other',[]),'pr')).toEqual(['presupuesto']);
  });
});
