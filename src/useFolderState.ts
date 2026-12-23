import { useCallback, useRef, useState } from 'react';
import type { Folder } from './types';
import { saveFolders } from './lib/db';

export function useFolderState(notifyStructuralChange:()=>void) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const foldersRef = useRef<Folder[]>([]);
  foldersRef.current = folders;
  const persistFolders = useCallback(async (nextFolders: Folder[], holdSync = false) => {
    setFolders(nextFolders);
    foldersRef.current = nextFolders;
    await saveFolders(nextFolders);
    if (!holdSync) notifyStructuralChange();
  }, [notifyStructuralChange]);

  return {folders,setFolders,foldersRef,persistFolders};
}
