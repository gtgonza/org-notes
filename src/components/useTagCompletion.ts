import { useRef, useState } from 'react';
import type { EditorView } from '@tiptap/pm/view';
import type { Note } from '../types';
import { tagAtCursor } from '../lib/liveTokens';
import { matchingTags, tagIndex } from '../lib/tagSuggestions';
import { runCommand } from '../lib/editorCommands';

interface Menu {
  view:EditorView;
  from:number;
  to:number;
  prefix:string;
  options:string[];
  active:number;
}

export function useTagCompletion(notes:Note[], currentId:string) {
  const [menu,render]=useState<Menu|null>(null);
  const live=useRef<Menu|null>(null);
  const library=useRef(notes);
  library.current=notes;
  const session=useRef<{from:number;index:ReturnType<typeof tagIndex>}|null>(null);
  const inserting=useRef(false);

  function show(next:Menu|null) {
    if(live.current===next) return;
    live.current=next;
    render(next);
  }
  function close() {
    session.current=null;
    show(null);
  }
  function update(view:EditorView,before:string) {
    if(inserting.current || !before.includes('#') || view.composing || !view.hasFocus()) return close();
    const token=tagAtCursor(view.state);
    if(!token) return close();
    // Freeze the vocabulary during this word. A partial tag saved by the
    // background autosave must never become a suggestion for itself.
    if(session.current?.from!==token.from) {
      session.current={from:token.from,index:tagIndex(library.current,currentId,token.others())};
    }
    const options=matchingTags(session.current.index,token.prefix);
    show(options.length ? {view,from:token.from,to:token.to,prefix:token.prefix,options,active:-1} : null);
  }
  function choose(tag:string) {
    const current=live.current;
    if(!current) return;
    const {view,from,to,prefix}=current;
    const token=tagAtCursor(view.state);
    close();
    if(token?.from!==from || token.to!==to || token.prefix!==prefix) return;
    const at=view.state.selection.$from;
    const space=at.parentOffset===at.parent.content.size ? ' ' : '';
    inserting.current=true;
    try {
      const tr=view.state.tr.insertText('#'+tag+space,from,to);
      runCommand(view,{type:'commit',transaction:tr.scrollIntoView()});
      view.focus();
    } finally { inserting.current=false; }
  }
  function keyDown(event:KeyboardEvent) {
    const current=live.current;
    if(!current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const {options,active}=current;
    if(event.key==='Escape') close();
    else if(event.key==='ArrowDown' || event.key==='ArrowUp') {
      const next=event.key==='ArrowDown'?active+1:(active<0?options.length-1:active-1);
      show({...current,active:(next+options.length)%options.length});
    } else if(event.key==='Tab' || (event.key==='Enter' && active>=0)) {
      choose(options[Math.max(0,active)]);
    } else return false;
    event.preventDefault();
    return true;
  }
  return {menu,update,choose,keyDown,close};
}
