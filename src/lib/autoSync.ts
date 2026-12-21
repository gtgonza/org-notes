import type { Folder, GithubSettings, Note, OrgNotesMetadata, SyncConflict, SyncStatus } from '../types';
import { GithubError, isAuthError, isRateLimitError, isTransientError } from './github';
import { hasPendingLocalChanges, reconcileAfterSync, runGithubSync, type SyncRunResult } from './sync';
import { loadSyncState, saveSyncState, type PersistedSyncState } from './syncState';

export const AUTO_PUSH_DEBOUNCE_MS = 1800;
export const AUTO_STRUCTURAL_DEBOUNCE_MS = 300;
export const AUTO_PULL_INTERVAL_MS = 75_000;
export const FOCUS_PULL_THROTTLE_MS = 20_000;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;

export type SyncReason = 'manual' | 'load' | 'focus' | 'interval' | 'online' | 'push' | 'retry';

export interface SyncEngineState {
  status: SyncStatus;
  message: string;
  lastSyncedAt: string | null;
  conflicts: SyncConflict[];
  pending: boolean;
}

export interface AutoSyncSnapshot {
  notes: Note[];
  folders: Folder[];
  metadata: OrgNotesMetadata;
  github: GithubSettings;
  skipNoteIds: string[];
}

export interface AutoSyncHost {
  getSnapshot: () => AutoSyncSnapshot;
  applyResult: (result: SyncRunResult, snapshot: AutoSyncSnapshot) => Promise<void> | void;
  onState: (state: SyncEngineState) => void;
  isOnline?: () => boolean;
  now?: () => number;
}

export function nextBackoffMs(attempt: number, retryAfterMs?: number | null): number {
  if (retryAfterMs && retryAfterMs > 0) return Math.min(Math.max(retryAfterMs, BACKOFF_BASE_MS), BACKOFF_MAX_MS * 2);
  const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt));
  return exp;
}

export function shouldRetrySyncError(error: unknown): boolean {
  if (isAuthError(error)) return false;
  if (error instanceof GithubError && error.kind === 'not-found') return false;
  if (isRateLimitError(error) || isTransientError(error)) return true;
  if (error instanceof GithubError && error.kind === 'conflict') return true;
  return error instanceof TypeError;
}

export function isConfigured(github: GithubSettings): boolean {
  return Boolean(github.repo.trim() && github.token.trim());
}

export function formatSyncStatus(state: SyncEngineState): string {
  if (state.message) return state.message;
  if (state.status === 'synced') return state.lastSyncedAt ? `Al día · ${formatClock(state.lastSyncedAt)}` : 'Al día';
  if (state.status === 'offline') return 'Sin conexión';
  if (state.status === 'syncing') return 'Sincronizando…';
  if (state.status === 'conflict') return 'Hay conflictos';
  if (state.status === 'error') return 'Error al sincronizar';
  return '';
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

export class AutoSyncEngine {
  private host: AutoSyncHost;
  private debounceMs: number;
  private structuralDebounceMs: number;
  private intervalMs: number;
  private focusThrottleMs: number;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private queued: SyncReason | null = null;
  private lastPullAt = 0;
  private retryAttempt = 0;
  private stopped = true;
  private state: SyncEngineState;
  private persist: PersistedSyncState;
  private idleWaiters: Array<() => void> = [];
  private paused = false;

  constructor(
    host: AutoSyncHost,
    options?: {
      debounceMs?: number;
      structuralDebounceMs?: number;
      intervalMs?: number;
      focusThrottleMs?: number;
      persist?: PersistedSyncState;
    },
  ) {
    this.host = host;
    this.debounceMs = options?.debounceMs ?? AUTO_PUSH_DEBOUNCE_MS;
    this.structuralDebounceMs = options?.structuralDebounceMs ?? AUTO_STRUCTURAL_DEBOUNCE_MS;
    this.intervalMs = options?.intervalMs ?? AUTO_PULL_INTERVAL_MS;
    this.focusThrottleMs = options?.focusThrottleMs ?? FOCUS_PULL_THROTTLE_MS;
    this.persist = options?.persist ?? safeLoadSyncState();
    this.state = {
      status: 'idle',
      message: '',
      lastSyncedAt: this.persist.lastSyncedAt,
      conflicts: [],
      pending: this.persist.pendingSync,
    };
  }

  getState(): SyncEngineState {
    return this.state;
  }

  start(): void {
    this.stopped = false;
    this.emit();
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.intervalTimer = setInterval(() => {
      if (!this.autoEnabled()) return;
      if (!this.online()) {
        this.setOffline();
        return;
      }
      void this.requestSync('interval');
    }, this.intervalMs);
    if (this.autoEnabled()) void this.requestSync('load');
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
  }

  notifyLocalChange(): void {
    this.schedulePush(this.debounceMs);
  }

  notifyStructuralChange(): void {
    this.schedulePush(this.structuralDebounceMs);
  }

  pause(): void {
    this.paused = true;
    if (this.pushTimer) {
      clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
  }

  resume(): void {
    this.paused = false;
    if (this.persist.pendingSync || this.queued) this.schedulePush(this.structuralDebounceMs);
  }

  isPaused(): boolean {
    return this.paused;
  }

  private schedulePush(delayMs: number): void {
    this.persist = { ...this.persist, pendingSync: true };
    safeSaveSyncState(this.persist);
    this.state = { ...this.state, pending: true };
    this.emit();
    if (!this.autoEnabled()) return;
    if (this.inFlight) {
      this.queued = this.queued ?? 'push';
    }
    if (this.paused) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.requestSync('push');
    }, delayMs);
  }

  notifyFocus(): void {
    if (!this.autoEnabled()) return;
    const now = this.now();
    if (now - this.lastPullAt < this.focusThrottleMs) return;
    void this.requestSync('focus');
  }

  notifyOnline(): void {
    this.retryAttempt = 0;
    if (!this.autoEnabled() && !this.persist.pendingSync) return;
    void this.requestSync('online');
  }

  notifyOffline(): void {
    this.setOffline();
  }

  async syncNow(): Promise<SyncEngineState> {
    this.state = { ...this.state, conflicts: [] };
    await this.requestSync('manual');
    await this.waitForIdle();
    return this.state;
  }

  private waitForIdle(): Promise<void> {
    if (!this.inFlight && !this.queued) return Promise.resolve();
    return new Promise((resolve) => {
      this.idleWaiters.push(resolve);
    });
  }

  private notifyIdle(): void {
    if (this.inFlight || this.queued) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const waiter of waiters) waiter();
  }

  clearConflicts(): void {
    this.state = { ...this.state, conflicts: [], status: this.state.status === 'conflict' ? 'idle' : this.state.status };
    this.emit();
  }

  markMetadataDirty(): void {
    this.persist = { ...this.persist, metadataDirty: true, pendingSync: true };
    safeSaveSyncState(this.persist);
    this.notifyStructuralChange();
  }

  private autoEnabled(): boolean {
    const { github } = this.host.getSnapshot();
    return isConfigured(github) && github.autoSync !== false;
  }

  private online(): boolean {
    return this.host.isOnline ? this.host.isOnline() : true;
  }

  private now(): number {
    return this.host.now ? this.host.now() : Date.now();
  }

  private async requestSync(reason: SyncReason): Promise<void> {
    if (this.stopped && reason !== 'manual') return;
    if (this.paused && reason !== 'manual') {
      this.queued = this.queued ?? reason;
      return;
    }
    const snapshot = this.host.getSnapshot();
    if (!isConfigured(snapshot.github)) return;
    if (reason !== 'manual' && snapshot.github.autoSync === false) return;
    if (this.state.conflicts.length && reason !== 'manual') return;

    if (!this.online()) {
      this.persist = { ...this.persist, pendingSync: true };
      safeSaveSyncState(this.persist);
      this.setOffline();
      return;
    }

    if (this.inFlight) {
      this.queued = reason;
      return;
    }

    this.inFlight = true;
    this.setState({ status: 'syncing', message: 'Sincronizando…' });
    const started = snapshot;
    try {
      const result = await runGithubSync({
        notes: started.notes,
        folders: started.folders,
        metadata: started.metadata,
        lastSyncedMetadata: this.persist.lastSyncedMetadata,
        lastCommitSha: this.persist.lastCommitSha,
        lastMetadataSha: this.persist.lastMetadataSha,
        metadataDirty: this.persist.metadataDirty,
        skipNoteIds: started.skipNoteIds,
        repo: started.github.repo,
        branch: started.github.branch || 'main',
        token: started.github.token,
      });

      const latest = this.host.getSnapshot();
      const notes = reconcileAfterSync(started.notes, latest.notes, result.notes);
      await this.host.applyResult({ ...result, notes }, started);

      if (result.conflicts.length) {
        this.retryAttempt = 0;
        this.persist = {
          ...this.persist,
          lastCommitSha: result.commitSha ?? this.persist.lastCommitSha,
          pendingSync: true,
        };
        safeSaveSyncState(this.persist);
        this.setState({
          status: 'conflict',
          message: 'Hay conflictos',
          conflicts: result.conflicts,
          pending: true,
        });
        return;
      }

      const pending = hasPendingLocalChanges(notes, result.folders, false, latest.skipNoteIds);
      this.retryAttempt = 0;
      this.lastPullAt = this.now();
      this.persist = {
        lastCommitSha: result.commitSha,
        lastMetadataSha: result.metadataSha,
        lastSyncedMetadata: result.metadata,
        lastSyncedAt: new Date(this.now()).toISOString(),
        metadataDirty: false,
        pendingSync: pending,
      };
      safeSaveSyncState(this.persist);
      this.setState({
        status: 'synced',
        message: '',
        lastSyncedAt: this.persist.lastSyncedAt,
        conflicts: [],
        pending,
      });
      if (pending) this.notifyLocalChange();
    } catch (error) {
      this.handleError(error);
    } finally {
      this.inFlight = false;
      const queued = this.queued;
      this.queued = null;
      if (queued && !this.stopped) void this.requestSync(queued);
      else this.notifyIdle();
    }
  }

  private handleError(error: unknown): void {
    const message = error instanceof Error ? error.message : 'Error al sincronizar';
    this.persist = { ...this.persist, pendingSync: true };
    safeSaveSyncState(this.persist);

    if (!this.online() || (error instanceof GithubError && error.kind === 'network')) {
      this.setOffline();
      this.scheduleRetry(error);
      return;
    }

    if (isAuthError(error)) {
      this.retryAttempt = 0;
      this.clearRetry();
      this.setState({ status: 'error', message, pending: true });
      return;
    }

    this.setState({ status: 'error', message, pending: true });
    if (shouldRetrySyncError(error)) this.scheduleRetry(error);
  }

  private scheduleRetry(error: unknown): void {
    if (!this.autoEnabled() && this.state.status !== 'offline') return;
    if (isAuthError(error)) return;
    const retryAfter = error instanceof GithubError ? error.retryAfterMs : null;
    const delay = nextBackoffMs(this.retryAttempt, retryAfter);
    this.retryAttempt += 1;
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.online()) {
        this.setOffline();
        return;
      }
      void this.requestSync('retry');
    }, delay);
  }

  private setOffline(): void {
    this.setState({
      status: 'offline',
      message: 'Sin conexión',
      pending: true,
    });
  }

  private setState(patch: Partial<SyncEngineState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    this.host.onState(this.state);
  }

  private clearRetry(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private clearTimers(): void {
    if (this.pushTimer) clearTimeout(this.pushTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.clearRetry();
    this.pushTimer = null;
    this.intervalTimer = null;
  }
}

function safeLoadSyncState(): PersistedSyncState {
  try {
    return loadSyncState();
  } catch {
    return {
      lastCommitSha: null,
      lastMetadataSha: null,
      lastSyncedMetadata: null,
      lastSyncedAt: null,
      metadataDirty: false,
      pendingSync: false,
    };
  }
}

function safeSaveSyncState(state: PersistedSyncState): void {
  try {
    saveSyncState(state);
  } catch {
    // localStorage may be unavailable in tests that don't stub it.
  }
}
