import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Note } from './types';

// The persistence and sync paths always see the latest edit. Only the React
// projection (sidebar, backlinks, search and task counts) waits for a pause.
export function useNoteProjection() {
  const [notes, renderNotes] = useState<Note[]>([]);
  const notesRef = useRef(notes);
  const pending = useRef<number | null>(null);

  const publish = useCallback(() => {
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = null;
    renderNotes(notesRef.current);
  }, []);

  const setNotes = useCallback((next: Note[], typing = false) => {
    notesRef.current = next;
    if (!typing) return publish();
    if (pending.current !== null) window.clearTimeout(pending.current);
    // Commit this version before another input can turn it into a stale echo.
    pending.current = window.setTimeout(() => flushSync(publish), 120);
  }, [publish]);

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

  return { notes, notesRef, setNotes };
}
