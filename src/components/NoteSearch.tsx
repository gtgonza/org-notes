import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { noteMatches, revealMatch, type Match } from '../lib/noteSearch';
import { foldPluginKey } from './live/extensions';
import { IconChevron, IconClose } from './Icons';

const searchKey=new PluginKey<DecorationSet>('noteMatches');
export const HighlightSearch=Extension.create({
  name:'highlightSearch',
  addProseMirrorPlugins(){
    return [new Plugin({
      key:searchKey,
      state:{
        init:()=>DecorationSet.empty,
        apply:(tr,prev)=>tr.getMeta(searchKey) ?? (tr.docChanged ? prev.map(tr.mapping,tr.doc) : prev),
      },
      props:{decorations:state=>searchKey.getState(state)},
    })];
  },
});

export interface SearchProps {
  searchClose:React.RefObject<(()=>void)|null>;
  searchText:string;
  searchRequest:number;
  onClearSearch:()=>void;
  onRevealSearch:(lines:number[])=>void;
}

function highlight(editor:Editor,hits:Match[],index:number) {
  const {state,view}=editor;
  const marks=hits.map(({from,to,atom},i)=>{
    const attrs={'data-hit':String(i),class:i===index?'note-hit current-hit':'note-hit'};
    return atom?Decoration.node(from,to,attrs):Decoration.inline(from,to,attrs);
  });
  view.dispatch(state.tr.setMeta(searchKey,DecorationSet.create(state.doc,marks)).setMeta('addToHistory',false));
}

export function NoteSearch({editor,toolbar,searchClose,searchText,searchRequest,onClearSearch,onRevealSearch}:
  SearchProps & {editor:Editor;toolbar:HTMLElement|null}) {
  const [status,setStatus]=useState({count:0,index:0});
  const [actions,setActions]=useState<{move:(delta:number)=>void;close:()=>void}>();
  useLayoutEffect(()=>{
    if(!searchText || editor.isDestroyed) return;
    let hits=noteMatches(editor.state.doc,searchText);
    let index=0;
    let timer:number|undefined;
    let frame:number|undefined;
    const show=(jump:boolean)=>{
      highlight(editor,hits,index);
      setStatus({count:hits.length,index});
      if(!jump || !hits.length) return;
      const target=editor.view.dom.querySelector('.current-hit');
      const folds=foldPluginKey.getState(editor.state);
      if(target?.closest('.is-folded-hidden') && folds)
        onRevealSearch(revealMatch(editor.state.doc,hits[index].from,folds.folded));
      if(frame!=null) cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(!editor.isDestroyed) editor.view.dom.querySelector('.current-hit')?.scrollIntoView({block:'center',inline:'nearest'});
      });
    };
    const refresh=()=>{
      window.clearTimeout(timer);
      timer=undefined;
      hits=noteMatches(editor.state.doc,searchText);
      index=Math.min(index,Math.max(0,hits.length-1));
      show(false);
    };
    // Map decorations immediately during edits. Rescan only after a pause.
    const changed=()=>{
      window.clearTimeout(timer);
      timer=window.setTimeout(refresh,150);
    };
    const move=(delta:number)=>{
      if(timer!=null) refresh();
      if(!hits.length) return;
      index=(index+delta+hits.length)%hits.length;
      show(true);
    };
    const close=()=>{
      if(timer!=null) refresh();
      const hit=hits[index];
      if(hit) {
        const {view,state}=editor;
        const caret=Selection.near(state.doc.resolve(hit.to));
        view.dispatch(state.tr.setSelection(caret).setMeta('addToHistory',false));
        view.focus();
      }
      onClearSearch();
    };
    const key=(event:KeyboardEvent)=>{
      if(event.defaultPrevented || event.isComposing || !(event.target instanceof Element)) return;
      const input=event.target.matches('.search');
      if(!input && !event.target.closest('.note-search,.live-editor,.note-item') && event.target!==document.body) return;
      if(event.target.closest('.math-source')) return;
      if(event.key==='Escape') {event.preventDefault();close();}
      else if(event.key==='F3' || (input && event.key==='Enter')) {
        event.preventDefault();
        move(event.shiftKey?-1:1);
      }
    };
    const root=editor.view.dom;
    const choose=(event:MouseEvent)=>{
      if(!(event.target instanceof Element)) return;
      const hit=event.target.closest<HTMLElement>('.note-hit');
      if(!hit || hit.matches('a,.live-math')) return;
      const selected=Number(hit.dataset.hit);
      if(!hits[selected] || selected===index) return;
      index=selected;
      show(false);
    };
    root.addEventListener('click',choose);
    searchClose.current=close;
    setActions({move,close});
    show(true);
    editor.on('update',changed);
    window.addEventListener('keydown',key);
    return ()=>{
      root.removeEventListener('click',choose);
      searchClose.current=null;
      editor.off('update',changed);
      window.removeEventListener('keydown',key);
      window.clearTimeout(timer);
      if(frame!=null) cancelAnimationFrame(frame);
      if(!editor.isDestroyed) highlight(editor,[],0);
    };
  },[editor,searchClose,searchText,searchRequest,onClearSearch,onRevealSearch]);

  if(!toolbar || !searchText) return null;
  return createPortal(<div className="note-search" role="group" aria-label="Coincidencias en la nota">
    <span aria-live="polite" title={status.count?searchText:'Sin coincidencias en el texto de la nota'}>
      {status.count?status.index+1:0} / {status.count}
    </span>
    <button className="icon-btn quiet" disabled={status.count<2} aria-label="Coincidencia anterior" title="Anterior (Mayús + F3)" onClick={()=>actions?.move(-1)}><IconChevron size={20}/></button>
    <button className="icon-btn quiet" disabled={status.count<2} aria-label="Coincidencia siguiente" title="Siguiente (F3)" onClick={()=>actions?.move(1)}><IconChevron size={20}/></button>
    <button className="icon-btn quiet" aria-label="Cerrar búsqueda" title="Cerrar búsqueda (Esc)" onClick={()=>actions?.close()}><IconClose size={17}/></button>
  </div>,toolbar);
}
