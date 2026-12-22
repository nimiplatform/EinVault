export interface ManagedBackendLike {
  waitForReady(): Promise<unknown>;
  stopAndWait(): Promise<void>;
}

export interface ManagedCompanionLike {
  serve(): Promise<void>;
  stop(): void;
}

export interface EinVaultSessionLifecycleDeps<
  TServices,
  TBackend extends ManagedBackendLike,
  TCompanion extends ManagedCompanionLike,
> {
  readonly createBackend: () => TBackend;
  readonly createCompanion: (services: TServices, backend: TBackend) => TCompanion;
  /** Destroys all open renderer windows and returns how many windows were destroyed. */
  readonly destroyAllWindows: () => number;
  readonly clearRendererSessionData: () => Promise<void>;
  readonly createMainWindow: () => Promise<void>;
  readonly setResettingRenderer: (active: boolean) => void;
  readonly onBackendReady?: (backend: TBackend) => void;
  readonly logError?: (scope: string, error: unknown) => void;
}

/**
 * Coordinates EinVault's embedded SvelteKit + SQLite backend, cross-app pets
 * companion provider, and account-scoped Electron renderer windows across
 * Nimi protected session readiness, unconditional invalidation, and app quit.
 *
 * Security invariants:
 * - `onSessionInvalidated` is ALWAYS unconditional (never retains or branches
 *   on `cause.retryable`).
 * - Invalidation stops any active integration companion, awaits clean exit of
 *   the running backend worker, clears renderer session cookies/storage, and
 *   destroys all windows before starting a fresh backend and window.
 * - Overlapping invalidations serialize backend teardown/startup so two
 *   SvelteKit processes never concurrently contend for `einvault.db`.
 */
export class EinVaultElectronSessionLifecycle<
  TServices,
  TBackend extends ManagedBackendLike,
  TCompanion extends ManagedCompanionLike,
> {
  private backend: TBackend | undefined;
  private companion: TCompanion | undefined;
  private quitting = false;
  private generation = 0;
  private needsWindowRestore = false;
  private serializedOp: Promise<void> = Promise.resolve();

  constructor(
    private readonly deps: EinVaultSessionLifecycleDeps<TServices, TBackend, TCompanion>,
  ) {}

  getBackend(): TBackend | undefined {
    return this.backend;
  }

  getCompanion(): TCompanion | undefined {
    return this.companion;
  }

  isQuitting(): boolean {
    return this.quitting;
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    const next = this.serializedOp.then(work, work);
    this.serializedOp = next.catch(() => undefined);
    return next;
  }

  private startBackendForCurrentGeneration(expectedGeneration: number): TBackend | undefined {
    if (this.quitting || expectedGeneration !== this.generation) {
      return undefined;
    }
    if (this.backend) {
      return this.backend;
    }
    const nextBackend = this.deps.createBackend();
    this.backend = nextBackend;
    this.deps.onBackendReady?.(nextBackend);
    return nextBackend;
  }

  async ensureBackend(): Promise<TBackend | undefined> {
    const myGen = this.generation;
    await this.serializedOp;
    return this.startBackendForCurrentGeneration(myGen);
  }

  onSessionReady(services: TServices): Promise<void> {
    const myGen = this.generation;
    this.companion?.stop();
    this.companion = undefined;

    return this.enqueue(async () => {
      if (this.quitting || myGen !== this.generation) {
        return;
      }
      const activeBackend = this.startBackendForCurrentGeneration(myGen);
      if (!activeBackend) {
        return;
      }
      const nextCompanion = this.deps.createCompanion(services, activeBackend);
      this.companion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        this.deps.logError?.('einvault-pets-companion', error);
      });
    });
  }

  /**
   * Unconditionally resets/tears down all session-scoped state, stops the
   * companion and embedded backend worker cleanly, clears renderer session
   * cookies/storage, and recreates a clean window when not quitting.
   * Deliberately accepts and ignores any invalidation cause (`cause.retryable`
   * is NEVER inspected or retained).
   */
  onSessionInvalidated(_cause?: unknown): Promise<void> {
    const myGen = ++this.generation;

    // Synchronously retire the companion and detach the backend so no new
    // requests can observe the invalidated backend instance.
    const previousCompanion = this.companion;
    this.companion = undefined;
    previousCompanion?.stop();

    const previousBackend = this.backend;
    this.backend = undefined;

    if (!this.quitting) {
      this.deps.setResettingRenderer(true);
    }

    return this.enqueue(async () => {
      try {
        // Destroy existing windows immediately so stale account UI cannot remain interactive.
        const destroyedCount = this.deps.destroyAllWindows();
        if (destroyedCount > 0) {
          this.needsWindowRestore = true;
        }

        // Cleanly stop the embedded EinVault SvelteKit/SQLite worker process.
        if (previousBackend) {
          await previousBackend.stopAndWait().catch((error: unknown) => {
            this.deps.logError?.('einvault-backend-stop', error);
          });
        }

        // Clear renderer session cookies and storage so no previous local session survives.
        await this.deps.clearRendererSessionData().catch((error: unknown) => {
          this.deps.logError?.('einvault-session-clear', error);
        });

        if (this.quitting || myGen !== this.generation) {
          return;
        }

        const freshBackend = this.startBackendForCurrentGeneration(myGen);
        if (freshBackend) {
          await freshBackend.waitForReady().catch((error: unknown) => {
            this.deps.logError?.('einvault-backend-restart', error);
          });
        }

        if (this.quitting || myGen !== this.generation) {
          return;
        }

        if (this.needsWindowRestore) {
          this.needsWindowRestore = false;
          await this.deps.createMainWindow().catch((error: unknown) => {
            this.deps.logError?.('nimi-app-session-reset', error);
          });
        }
      } finally {
        if (myGen === this.generation) {
          this.deps.setResettingRenderer(false);
        }
      }
    });
  }

  shutdown(): Promise<void> {
    this.quitting = true;
    this.generation += 1;

    const previousCompanion = this.companion;
    this.companion = undefined;
    previousCompanion?.stop();

    const previousBackend = this.backend;
    this.backend = undefined;

    return this.enqueue(async () => {
      if (previousBackend) {
        await previousBackend.stopAndWait().catch((error: unknown) => {
          this.deps.logError?.('einvault-backend-shutdown', error);
        });
      }
    });
  }
}
