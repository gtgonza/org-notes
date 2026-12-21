import type { OrgNotesMetadata } from '../types';
import { emptyMetadata, parseMetadata } from './orgNotesMeta';

const SYNC_STATE_KEY = 'org-notes-sync-state';

export interface PersistedSyncState {
  lastCommitSha: string | null;
  lastMetadataSha: string | null;
  lastSyncedMetadata: OrgNotesMetadata | null;
  lastSyncedAt: string | null;
  metadataDirty: boolean;
  pendingSync: boolean;
}

export const DEFAULT_SYNC_STATE: PersistedSyncState = {
  lastCommitSha: null,
  lastMetadataSha: null,
  lastSyncedMetadata: null,
  lastSyncedAt: null,
  metadataDirty: false,
  pendingSync: false,
};

export function loadSyncState(): PersistedSyncState {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY);
    if (!raw) return { ...DEFAULT_SYNC_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistedSyncState>;
    return {
      lastCommitSha: typeof parsed.lastCommitSha === 'string' ? parsed.lastCommitSha : null,
      lastMetadataSha: typeof parsed.lastMetadataSha === 'string' ? parsed.lastMetadataSha : null,
      lastSyncedMetadata: parsed.lastSyncedMetadata ? parseMetadata(JSON.stringify(parsed.lastSyncedMetadata)) : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      metadataDirty: Boolean(parsed.metadataDirty),
      pendingSync: Boolean(parsed.pendingSync),
    };
  } catch {
    return { ...DEFAULT_SYNC_STATE };
  }
}

export function saveSyncState(state: PersistedSyncState): void {
  localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
}

export function markMetadataDirty(state: PersistedSyncState = loadSyncState()): PersistedSyncState {
  const next = { ...state, metadataDirty: true, pendingSync: true };
  saveSyncState(next);
  return next;
}

export function markPendingSync(state: PersistedSyncState = loadSyncState()): PersistedSyncState {
  const next = { ...state, pendingSync: true };
  saveSyncState(next);
  return next;
}

export function metadataOrEmpty(state: PersistedSyncState): OrgNotesMetadata {
  return state.lastSyncedMetadata ?? emptyMetadata();
}
