import type { ServerRunEventStream } from './serverRunFetchEventStream';
import { serverRunRecoveryDelay } from './serverRunRecovery';

export const SERVER_RUN_IDLE_LIMIT_MS = 180_000;

/** Owns the browser fetch event stream and reconnect timer for one hook instance. */
export class ServerRunEventSession {
  private source: ServerRunEventStream | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private epoch = 0;
  private recoveryAttempt = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private watchedRun: string | null = null;
  private lastProgressAt = 0;
  private onIdle: (() => void) | null = null;
  private readonly reconnect: (runId: string) => void;

  constructor(reconnect: (runId: string) => void) {
    this.reconnect = reconnect;
  }

  beginConnection(runId?: string, onIdle?: () => void): number {
    this.close();
    if (runId && onIdle) {
      if (this.watchedRun !== runId) {
        this.watchedRun = runId;
        this.lastProgressAt = Date.now();
      }
      this.onIdle = onIdle;
      this.armIdleTimer();
    }
    return this.epoch;
  }

  private armIdleTimer(): void {
    clearTimeout(this.idleTimer ?? undefined);
    if (!this.onIdle || !this.watchedRun) return;
    const remaining = Math.max(0, SERVER_RUN_IDLE_LIMIT_MS - (Date.now() - this.lastProgressAt));
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.onIdle?.();
    }, remaining);
  }

  markProgress(): void {
    if (!this.watchedRun) return;
    this.lastProgressAt = Date.now();
    this.recoveryAttempt = 0;
    this.armIdleTimer();
  }

  isCurrent(epoch: number): boolean {
    return epoch === this.epoch;
  }

  close(): void {
    this.epoch += 1;
    this.source?.close();
    this.source = null;
    this.clearReconnectTimer();
    clearTimeout(this.idleTimer ?? undefined);
    this.idleTimer = null;
  }

  attach(source: ServerRunEventStream, epoch: number): boolean {
    if (!this.isCurrent(epoch)) {
      source.close();
      return false;
    }
    this.source = source;
    return true;
  }

  retry(runId: string): void {
    this.source?.close();
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => this.reconnect(runId), 250);
  }

  scheduleReconnect(runId: string): void {
    this.scheduleRecovery(() => this.reconnect(runId));
  }

  scheduleRecovery(recover: () => void): void {
    this.clearReconnectTimer();
    const delay = serverRunRecoveryDelay(this.recoveryAttempt++);
    this.reconnectTimer = setTimeout(recover, delay);
  }

  handleTransportError(source: ServerRunEventStream, runId: string): void {
    if (this.source !== source) return;
    source.close();
    this.source = null;
    this.scheduleReconnect(runId);
  }

  markOpened(source: ServerRunEventStream): void {
    // An open connection is not evidence that the run made progress.
    void source;
  }

  resetRecovery(): void {
    this.recoveryAttempt = 0;
    this.watchedRun = null;
    this.onIdle = null;
    clearTimeout(this.idleTimer ?? undefined);
    this.idleTimer = null;
  }

  private clearReconnectTimer(): void {
    clearTimeout(this.reconnectTimer ?? undefined);
    this.reconnectTimer = null;
  }
}
