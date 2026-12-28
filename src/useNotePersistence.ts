import type { RefObject, Dispatch, SetStateAction } from 'react';
import { go } from './lib/navigation';
import type { BodyEdit } from './lib/editorBuffer';
import { preserveChanges, reportStorageError } from './lib/db';
import { checkpointEdits } from './lib/editRecovery';
import { useCallback, useEffect, useRef } from 'react';
import type { AppSettings, Note } from './types';
import { deleteNoteRecord, saveNote, saveNotes } from './lib/db';
import { assignNoteSlugs, nowIso, touchNote } from './lib/notes';
import { discardDraftNotes, draftsToDiscard, forgetDraft, loadDraftState, markDraftTouched, notesToPersist, saveDraftState, shouldIgnoreDraftEditorUpdate, shouldMarkDraftTouched, untouchedDraftIds } from './lib/drafts';
import { FirebaseSyncEngine } from './lib/firebaseSync';
import { titleFromBody } from './lib/frontmatter';

// Release the immutable editor tree after the first read. Closed notes must
// never retain a ProseMirror document through a lazy property.
function pendingEdit(note:Note, edit:BodyEdit):Note {
  let source:BodyEdit | undefined=edit;
  let text='';
  return {...note,updated:nowIso(),dirty:true,blockIds:edit.blockIds,
    get body(){
      if (source) {
        text=source.body;
        source=undefined;
      }
      return text;
    },
  };
}

export function useNotePersistence({notesRef,setNotes,stageNote,engineRef,notifyLocalChange,notifyStructuralChange,setSettings,currentIdRef}:{
  notesRef:RefObject<Note[]>;
  setNotes:(next:Note[])=>void;
  stageNote:(note:Note)=>void;
  engineRef:RefObject<FirebaseSyncEngine|null>;
  notifyLocalChange:()=>void;
  notifyStructuralChange:()=>void;
  setSettings:Dispatch<SetStateAction<AppSettings>>;
  currentIdRef:RefObject<string|null>;
}) {
  const saveTimer = useRef<number | null>(null);
  const pendingSave = useRef<Note | null>(null);
  const firstPendingAt = useRef(0);
  const saving = useRef(new Map<string, Note>());
  const flushPendingSave = useCallback(() => {
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (pending && notesToPersist([pending], loadDraftState()).length) {
      const writes = saving.current;
      writes.set(pending.id, pending);
      void saveNote(pending).then(() => {
        if (writes.get(pending.id) === pending) writes.delete(pending.id);
      }).catch(reportStorageError);
    }
  }, []);

  const persist = useCallback((next: Note, typing = false) => {
    if (typing) stageNote(next);
    else setNotes(notesRef.current.map(n => n.id === next.id ? next : n));
    const drafts = loadDraftState();
    if (notesToPersist([next], drafts).length === 0) return;
    if (pendingSave.current && pendingSave.current.id !== next.id) flushPendingSave();
    const now = performance.now();
    if (!pendingSave.current) firstPendingAt.current = now;
    pendingSave.current = next;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    // Bound the unsaved window even when typing continuously.
    const delay = Math.min(180, Math.max(0, firstPendingAt.current + 1000 - now));
    saveTimer.current = window.setTimeout(flushPendingSave, delay);
    engineRef.current?.notifyNoteEdit(next.id);
  }, [setNotes, stageNote, flushPendingSave, notesRef]);

  const persistNow = useCallback(async (nextNotes: Note[], structural = false, holdSync = false) => {
    preserveChanges(notesRef.current,nextNotes,'Organización');
    setNotes(nextNotes);
    const drafts = loadDraftState();
    const ephemeralIds = new Set(untouchedDraftIds(nextNotes, drafts));
    // This snapshot supersedes delayed writes, including moves and deletions.
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    pendingSave.current = null;
    await saveNotes(notesToPersist(nextNotes, drafts));
    for (const id of ephemeralIds) await deleteNoteRecord(id);
    if (holdSync) return;
    if (structural) notifyStructuralChange();
    else notifyLocalChange();
  }, [notifyLocalChange, notifyStructuralChange]);

  const discardEmptyDrafts = useCallback(async (keepId?: string | null) => {
    const state = loadDraftState();
    const discarded = draftsToDiscard(notesRef.current, state, keepId);
    if (!discarded.length) return notesRef.current;
    let nextState = state;
    for (const note of discarded) {
      nextState = forgetDraft(nextState, note.id);
      if (!note.githubSha && !note.lastSyncedUpdated) await deleteNoteRecord(note.id);
    }
    saveDraftState(nextState);
    const next = discardDraftNotes(notesRef.current, discarded);
    const discardedIds = new Set(discarded.map((note) => note.id));
    setSettings((s) => ({
      ...s,
      lastNoteId: s.lastNoteId && discardedIds.has(s.lastNoteId) ? keepId ?? null : s.lastNoteId,
      pinnedNotes: s.pinnedNotes.filter((id) => !discardedIds.has(id)),
    }));
    await persistNow(next);
    return next;
  }, [persistNow]);
  const leaveUntouchedDraft = useCallback(async () => {
    const currentId = currentIdRef.current;
    const next = await discardEmptyDrafts();
    if (currentId && !next.some((note) => note.id === currentId && !note.deleted)) {
      go({ kind: 'home' });
    }
    return next;
  }, [discardEmptyDrafts]);

  useEffect(() => {
    const onLeave = () => {
      flushPendingSave();
      const writes = saving.current;
      if (writes.size) {
        checkpointEdits(notesRef.current.filter(note => writes.get(note.id) === note));
      }
      void discardEmptyDrafts();
    };
    const onVisibility = () => {
      if (document.hidden) flushPendingSave();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [discardEmptyDrafts, flushPendingSave]);

  const updateBody = useCallback(
    (note: Note, edit: string | BodyEdit) => {
      const drafts = loadDraftState();
      if (typeof edit !== 'string' && edit.knownTitle===note.title && (!drafts.ids.includes(note.id) || drafts.touched.includes(note.id))) {
        persist(pendingEdit(note,edit),true);
        return;
      }
      const body=typeof edit==='string' ? edit : edit.body;
      // Empty fallback: when the title heading is erased, the title becomes '' (shown as 'Sin título') and the slug falls back to the note's stable id, instead of keeping a stale title.
      if (shouldIgnoreDraftEditorUpdate(note, body, drafts)) return;
      const touched = touchNote(note, { body, title: titleFromBody(body, '') });
      if (typeof edit!=='string') touched.blockIds=edit.blockIds;
      if (shouldMarkDraftTouched(note, body, drafts)) {
        saveDraftState(markDraftTouched(drafts, note.id));
      }
      if (touched.title === note.title) {
        persist(touched, true);
        return;
      }
      const previous = notesRef.current;
      const nextNotes = assignNoteSlugs(previous.map((item) => (item.id === touched.id ? touched : item)));
      const next = nextNotes.find((item) => item.id === touched.id) ?? touched;
      persist(next);
      if (nextNotes.some((item, index) => item.id !== next.id && item.slug !== previous[index].slug)) {
        setNotes(nextNotes);
        notifyLocalChange();
        void saveNotes(notesToPersist(nextNotes, loadDraftState()));
      }
    },
    [persist, notesRef, setNotes, notifyLocalChange],
  );


  function updateInk(id:string, ink?:string, layout?:string) {
    const note = notesRef.current.find(n => n.id === id);
    if (!note || note.deleted || note.ink === ink) return;
    const drafts = loadDraftState();
    if (drafts.ids.includes(id)) saveDraftState(markDraftTouched(drafts,id));
    persist({...note, ink, blockIds:layout??note.blockIds, updated:nowIso(), dirty:true});
  }

  return {updateInk,persist,persistNow,flushPendingSave,discardEmptyDrafts,leaveUntouchedDraft,updateBody};
}
