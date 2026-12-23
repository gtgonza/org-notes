import type { RefObject, Dispatch, SetStateAction } from 'react';
import { keepVersion, preserveChanges } from './lib/db';
import { useEffect, useState } from 'react';
import type { AppSettings, Folder, Note, SyncStatus } from './types';
import { saveFolders, saveNotes, saveWorkspaceUpdated } from './lib/db';
import { assignNoteSlugs } from './lib/notes';
import { loadDraftState, notesToPersist, untouchedDraftIds } from './lib/drafts';
import { FirebaseSyncEngine, formatCloudStatus, metadataFromCloudState, type FirebaseSyncState } from './lib/firebaseSync';
import { savePersonalDictionary, type PersonalDictionary } from './lib/dictionary';

export function useCloudSync(ready:boolean, { notesRef, setNotes, foldersRef, setFolders, settingsRef, setSettings, dictionaryRef, setDictionary, currentIdRef, metadataUpdatedRef, restoring, applyingRemote, engineRef, flushPendingSave }:{
  notesRef:RefObject<Note[]>;
  setNotes:(next:Note[])=>void;
  foldersRef:RefObject<Folder[]>;
  setFolders:(folders:Folder[])=>void;
  settingsRef:RefObject<AppSettings>;
  setSettings:Dispatch<SetStateAction<AppSettings>>;
  dictionaryRef:RefObject<PersonalDictionary>;
  setDictionary:(d:PersonalDictionary)=>void;
  currentIdRef:RefObject<string|null>;
  metadataUpdatedRef:RefObject<string>;
  restoring:RefObject<boolean>;
  applyingRemote:RefObject<boolean>;
  engineRef:RefObject<FirebaseSyncEngine|null>;
  flushPendingSave:()=>void;
}) {
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [syncMessage, setSyncMessage] = useState('Conectar nube');
  const [cloudState, setCloudState] = useState<FirebaseSyncState | null>(null);
  useEffect(() => {
    if (!ready) return;
    const engine = new FirebaseSyncEngine({
      preserveRemote: note => keepVersion(note,'Nube'),
      getSnapshot: () => {
        const drafts = loadDraftState();
        const skipNoteIds = untouchedDraftIds(notesRef.current, drafts);
        return {
          notes: notesToPersist(notesRef.current, drafts),
          folders: foldersRef.current,
          metadata: metadataFromCloudState(
            settingsRef.current,
            foldersRef.current,
            notesToPersist(notesRef.current, drafts),
            metadataUpdatedRef.current,
          ),
          dictionary: dictionaryRef.current,
          skipNoteIds,
          activeNoteId: currentIdRef.current,
        };
      },
      applyRemote: async (result) => {
        if (restoring.current) throw new Error('Restauración en curso');
        applyingRemote.current = true;
        try {
          const drafts = loadDraftState();
          const ephemeral = notesRef.current.filter((note) => untouchedDraftIds([note], drafts).includes(note.id));
          const remoteNotes = assignNoteSlugs([
            ...result.notes.filter((note) => !ephemeral.some((draft) => draft.id === note.id)),
            ...ephemeral,
          ]);
          flushPendingSave();
          preserveChanges(notesRef.current,remoteNotes,'Antes de sincronizar');
          setNotes(remoteNotes);
          await saveNotes(notesToPersist(remoteNotes, drafts));
          setFolders(result.folders);
          foldersRef.current = result.folders;
          await saveFolders(result.folders);
          metadataUpdatedRef.current = result.metadata.updated;
          saveWorkspaceUpdated(result.metadata.updated);
          setSettings((current) => ({
            ...current,
            sectionColors: result.metadata.sectionColors,
            pinnedNotes: result.metadata.pinnedNotes,
            pinnedFolders: result.metadata.pinnedFolders,
          }));
          dictionaryRef.current = result.dictionary;
          setDictionary(result.dictionary);
          savePersonalDictionary(result.dictionary);
        } finally {
          applyingRemote.current = false;
        }
      },
      onState: (state) => {
        setCloudState(state);
        setSyncStatus(state.status);
        setSyncMessage(formatCloudStatus(state, 'sidebar'));
      },
      isOnline: () => navigator.onLine,
    });
    engineRef.current = engine;
    engine.start();

    const onOnline = () => engine.notifyOnline();
    const onOffline = () => engine.notifyOffline();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) engine.notifyOffline();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      engine.stop();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [ready]);

  return {syncStatus,syncMessage,cloudState};
}
