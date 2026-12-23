import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Note } from './types';

// The persistence and sync paths always see the latest edit. Only the React
// projection (sidebar, backlinks, search and task counts) waits for a pause.
export function useNoteProjection() {
  const [notes, renderNotes] = useState<Note[]>([]);
  // A burst replaces one pending note. Build the library array only for a
  // reader (React, save/export, navigation or sync), never once per key.
  const [projection] = useState(()=>createProjection(notes));
  const notesRef = projection.notesRef;
  const pending = useRef<number | null>(null);

  const publish = useCallback(() => {
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = null;
    renderNotes(notesRef.current);
  }, []);

  const setNotes = useCallback((next: Note[]) => {
    notesRef.current = next;
    publish();
  }, [notesRef,publish]);

  useEffect(() => {
    // Publish before other controls read the note (export, duplicate, move).
    const beforeAction = () => {
      if (pending.current !== null) flushSync(publish);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.key === 'Escape' ||
          !(event.target instanceof Element && event.target.closest('.live-editor'))) beforeAction();
    };
    const events = ['pointerdown', 'click', 'focusout', 'hashchange'] as const;
    for (const name of events) window.addEventListener(name, beforeAction, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      for (const name of events) window.removeEventListener(name, beforeAction, true);
      window.removeEventListener('keydown', onKey, true);
      if (pending.current !== null) window.clearTimeout(pending.current);
    };
  }, [publish]);

  const stageNote = useCallback((note:Note) => {
    projection.stage(note);
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => flushSync(publish),120);
  },[projection,publish]);

  return { notes, notesRef, setNotes, stageNote };
}

export function createProjection(initial:Note[]) {
  let list=initial;
  let edit:Note|undefined;
  const notesRef={
    get current() {
      if (edit) {
        const next=edit;
        list=list.map(n=>n.id===next.id ? next : n);
        edit=undefined;
      }
      return list;
    },
    set current(next:Note[]) {
      list=next;
      edit=undefined;
    },
  };
  return {notesRef,stage(next:Note){
    if (edit && edit.id!==next.id) void notesRef.current;
    edit=next;
  }};
}
