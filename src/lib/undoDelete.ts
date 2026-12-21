import type { AppSettings, Folder, Note } from '../types';
import { isInsideFolder, normalizeFolder } from './paths';

export const UNDO_DELETE_MS = 5500;

export interface NoteDeleteUndo {
  kind: 'note';
  note: Note;
  pinned: boolean;
}

export interface FolderDeleteUndo {
  kind: 'folder';
  path: string;
  folders: Folder[];
  notes: Array<Pick<Note, 'id' | 'folder' | 'slug' | 'dirty' | 'updated'>>;
  sectionColors: Record<string, string>;
  pinnedFolders: string[];
  collapsedFolders: string[];
  selectedFolder: string;
}

export type DeleteUndo = NoteDeleteUndo | FolderDeleteUndo;

export function snapshotNoteDelete(note: Note, pinnedNotes: string[]): NoteDeleteUndo {
  return {
    kind: 'note',
    note: { ...note },
    pinned: pinnedNotes.includes(note.id),
  };
}

export function snapshotFolderDelete(
  path: string,
  folders: Folder[],
  notes: Note[],
  settings: Pick<AppSettings, 'sectionColors' | 'pinnedFolders' | 'collapsedFolders' | 'selectedFolder'>,
): FolderDeleteUndo {
  const source = normalizeFolder(path);
  return {
    kind: 'folder',
    path: source,
    folders: folders
      .filter((folder) => folder.path === source || folder.path.startsWith(`${source}/`))
      .map((folder) => ({ ...folder })),
    notes: notes
      .filter((note) => !note.deleted && isInsideFolder(note.folder, source))
      .map((note) => ({
        id: note.id,
        folder: note.folder,
        slug: note.slug,
        dirty: note.dirty,
        updated: note.updated,
      })),
    sectionColors: { ...settings.sectionColors },
    pinnedFolders: [...settings.pinnedFolders],
    collapsedFolders: [...settings.collapsedFolders],
    selectedFolder: settings.selectedFolder,
  };
}

export function restoreDeletedNote(notes: Note[], snapshot: NoteDeleteUndo, stamp = new Date().toISOString()): Note[] {
  return notes.map((note) => {
    if (note.id !== snapshot.note.id) return note;
    return {
      ...snapshot.note,
      deleted: false,
      dirty: true,
      updated: stamp,
    };
  });
}

export function restoreDeletedFolder(
  folders: Folder[],
  notes: Note[],
  snapshot: FolderDeleteUndo,
  stamp = new Date().toISOString(),
): { folders: Folder[]; notes: Note[] } {
  const restoredFolders = [...folders];
  for (const original of snapshot.folders) {
    const index = restoredFolders.findIndex((folder) => folder.path === original.path);
    const revived: Folder = {
      ...original,
      deleted: false,
      dirty: true,
      updated: stamp,
    };
    if (index === -1) restoredFolders.push(revived);
    else restoredFolders[index] = revived;
  }

  const byId = new Map(snapshot.notes.map((note) => [note.id, note]));
  const restoredNotes = notes.map((note) => {
    const original = byId.get(note.id);
    if (!original) return note;
    return {
      ...note,
      folder: original.folder,
      slug: original.slug,
      deleted: false,
      dirty: true,
      updated: stamp,
    };
  });

  return { folders: restoredFolders, notes: restoredNotes };
}

export function restoreFolderSettings(
  settings: AppSettings,
  snapshot: FolderDeleteUndo,
): AppSettings {
  return {
    ...settings,
    sectionColors: { ...snapshot.sectionColors },
    pinnedFolders: [...snapshot.pinnedFolders],
    collapsedFolders: [...snapshot.collapsedFolders],
    selectedFolder: snapshot.selectedFolder,
  };
}

export function undoToastLabel(kind: DeleteUndo['kind']): string {
  return kind === 'note' ? 'Nota eliminada · Deshacer' : 'Sección eliminada · Deshacer';
}

export function pendingDeleteHoldsSync(undo: DeleteUndo | null): boolean {
  return undo != null;
}
