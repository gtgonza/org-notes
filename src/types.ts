export type TodoState = 'TODO' | 'DONE';

export type ViewMode = 'edit' | 'preview' | 'split';

export type GlobalFold = 'overview' | 'contents' | 'all';

export type Theme = 'light' | 'dark';

export interface Note {
  id: string;
  slug: string;
  title: string;
  body: string;
  folder: string;
  created: string;
  updated: string;
  deleted: boolean;
  dirty: boolean;
  githubSha: string | null;
  lastSyncedBody: string | null;
  lastSyncedTitle: string | null;
  lastSyncedUpdated: string | null;
  lastSyncedPath: string | null;
}

export interface Folder {
  path: string;
  created: string;
  updated: string;
  deleted: boolean;
  dirty: boolean;
  githubSha: string | null;
}

export interface Heading {
  line: number;
  level: number;
  text: string;
  todo: TodoState | null;
  raw: string;
}

export interface WikiLink {
  target: string;
  alias: string | null;
  heading: string | null;
  raw: string;
  index: number;
}

export interface TagMatch {
  tag: string;
  index: number;
}

export interface TodoItem {
  noteId: string;
  noteTitle: string;
  folder: string;
  line: number;
  text: string;
  title: string;
  kind: 'heading' | 'check';
  done: boolean;
  due: string | null;
}

export type TodoBucket = 'overdue' | 'today' | 'week' | 'later' | 'undated';

export interface Backlink {
  fromId: string;
  fromTitle: string;
  snippet: string;
}

export interface SearchHit {
  note: Note;
  score: number;
  reason: string;
}

export interface GithubSettings {
  repo: string;
  branch: string;
  token: string;
  autoSync: boolean;
}

export interface OrgNotesMetadata {
  version: 1;
  updated: string;
  sectionColors: Record<string, string>;
  pinnedNotes: string[];
  pinnedFolders: string[];
  emptyFolders: string[];
}

export interface SyncConflict {
  noteId: string;
  slug: string;
  title: string;
  localBody: string;
  remoteBody: string;
  remoteSha: string | null;
  remoteDeleted: boolean;
  remotePath: string | null;
  remoteFolder: string | null;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'conflict' | 'error';

export interface AppSettings {
  theme: Theme;
  viewMode: ViewMode;
  lastNoteId: string | null;
  sidebarCollapsed: boolean;
  collapsedFolders: string[];
  selectedFolder: string;
  sectionColors: Record<string, string>;
  pinnedNotes: string[];
  pinnedFolders: string[];
  pinnedCollapsed: boolean;
}
