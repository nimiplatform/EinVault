import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EinVaultElectronSessionLifecycle,
  type ManagedBackendLike,
  type ManagedCompanionLike,
} from '../../src-electron/session-lifecycle.js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

interface FakeBackend extends ManagedBackendLike {
  readonly id: number;
  stopped: boolean;
}

interface FakeCompanion extends ManagedCompanionLike {
  readonly id: number;
  readonly backendId: number;
  stopped: boolean;
  served: boolean;
}

describe('Desktop Electron onSessionInvalidated & backend lifecycle', () => {
  it('unconditionally tears down companion, stops backend worker cleanly, clears session storage, and recreates window even when cause.retryable is true', async () => {
    const events: string[] = [];
    const backends: FakeBackend[] = [];
    const companions: FakeCompanion[] = [];
    let openWindows = 1;
    let resettingFlag = false;

    const lifecycle = new EinVaultElectronSessionLifecycle<
      { token: string },
      FakeBackend,
      FakeCompanion
    >({
      createBackend: () => {
        const id = backends.length + 1;
        events.push(`backend:create:${id}`);
        const instance: FakeBackend = {
          id,
          stopped: false,
          async waitForReady() {
            events.push(`backend:ready:${id}`);
            return { id };
          },
          async stopAndWait() {
            events.push(`backend:stop-start:${id}`);
            await new Promise((resolve) => setTimeout(resolve, 20));
            instance.stopped = true;
            events.push(`backend:stop-done:${id}`);
          },
        };
        backends.push(instance);
        return instance;
      },
      createCompanion: (services, backend) => {
        const id = companions.length + 1;
        events.push(`companion:create:${id}:backend=${backend.id}:token=${services.token}`);
        const instance: FakeCompanion = {
          id,
          backendId: backend.id,
          stopped: false,
          served: false,
          async serve() {
            instance.served = true;
            events.push(`companion:serve:${id}`);
          },
          stop() {
            instance.stopped = true;
            events.push(`companion:stop:${id}`);
          },
        };
        companions.push(instance);
        return instance;
      },
      destroyAllWindows: () => {
        const destroyed = openWindows;
        openWindows = 0;
        events.push(`windows:destroy:${destroyed}`);
        return destroyed;
      },
      clearRendererSessionData: async () => {
        events.push('session:clear-storage');
      },
      createMainWindow: async () => {
        expect(resettingFlag).toBe(true);
        openWindows += 1;
        events.push('windows:create');
      },
      setResettingRenderer: (active) => {
        resettingFlag = active;
        events.push(`resetting:${active}`);
      },
    });

    await lifecycle.ensureBackend();
    await lifecycle.onSessionReady({ token: 'sess-1' });
    expect(backends).toHaveLength(1);
    expect(companions).toHaveLength(1);
    expect(companions[0]?.served).toBe(true);

    // Fire onSessionInvalidated WITH retryable: true — MUST STILL perform full unconditional teardown!
    await lifecycle.onSessionInvalidated({ reasonCode: 'transient-error', retryable: true });

    expect(companions[0]?.stopped).toBe(true);
    expect(backends[0]?.stopped).toBe(true);
    expect(backends).toHaveLength(2);
    expect(lifecycle.getBackend()?.id).toBe(2);
    expect(lifecycle.getCompanion()).toBeUndefined();
    expect(openWindows).toBe(1);
    expect(resettingFlag).toBe(false);

    // Verify exact ordering: old backend MUST finish stopping BEFORE fresh backend is created!
    const stopDoneIdx = events.indexOf('backend:stop-done:1');
    const clearStorageIdx = events.indexOf('session:clear-storage');
    const createFreshIdx = events.indexOf('backend:create:2');
    const recreateWindowIdx = events.indexOf('windows:create');
    expect(stopDoneIdx).toBeGreaterThan(-1);
    expect(clearStorageIdx).toBeGreaterThan(stopDoneIdx);
    expect(createFreshIdx).toBeGreaterThan(clearStorageIdx);
    expect(recreateWindowIdx).toBeGreaterThan(createFreshIdx);

    // Subsequent onSessionReady attaches new companion to the fresh backend #2
    await lifecycle.onSessionReady({ token: 'sess-2' });
    expect(companions).toHaveLength(2);
    expect(companions[1]?.backendId).toBe(2);

    // Also verify retryable: false invalidation tears down unconditionally
    await lifecycle.onSessionInvalidated({ reasonCode: 'session-revoked', retryable: false });
    expect(companions[1]?.stopped).toBe(true);
    expect(backends[1]?.stopped).toBe(true);
    expect(backends).toHaveLength(3);
    expect(openWindows).toBe(1);

    // Shutdown stops active backend cleanly without creating a replacement
    await lifecycle.shutdown();
    expect(backends[2]?.stopped).toBe(true);
    expect(backends).toHaveLength(3);
    expect(lifecycle.getBackend()).toBeUndefined();
  });

  it('serializes overlapping invalidations without creating duplicate backends or windows', async () => {
    let backendSeq = 0;
    let openWindows = 1;
    let createWindowCount = 0;

    const lifecycle = new EinVaultElectronSessionLifecycle<
      Record<string, never>,
      FakeBackend,
      FakeCompanion
    >({
      createBackend: () => {
        const id = ++backendSeq;
        const b: FakeBackend = {
          id,
          stopped: false,
          async waitForReady() {},
          async stopAndWait() {
            await new Promise((resolve) => setTimeout(resolve, 25));
            b.stopped = true;
          },
        };
        return b;
      },
      createCompanion: (_s, b) => ({
        id: b.id,
        backendId: b.id,
        stopped: false,
        served: false,
        async serve() {},
        stop() {},
      }),
      destroyAllWindows: () => {
        const destroyed = openWindows;
        openWindows = 0;
        return destroyed;
      },
      clearRendererSessionData: async () => {},
      createMainWindow: async () => {
        createWindowCount += 1;
        openWindows += 1;
      },
      setResettingRenderer: () => {},
    });

    await lifecycle.ensureBackend();
    expect(backendSeq).toBe(1);

    // Trigger two overlapping invalidations back-to-back
    const p1 = lifecycle.onSessionInvalidated({ retryable: true });
    const p2 = lifecycle.onSessionInvalidated({ retryable: false });
    await Promise.all([p1, p2]);

    // Only ONE replacement backend (#2) and ONE restored window should have been created!
    expect(backendSeq).toBe(2);
    expect(createWindowCount).toBe(1);
    expect(openWindows).toBe(1);

    await lifecycle.shutdown();
  });

  it('tears down cleanly on invalidation during quit without respawning backend or windows', async () => {
    let backendSeq = 0;
    let windowCreateCalls = 0;

    const lifecycle = new EinVaultElectronSessionLifecycle<
      Record<string, never>,
      FakeBackend,
      FakeCompanion
    >({
      createBackend: () => {
        const id = ++backendSeq;
        const b: FakeBackend = {
          id,
          stopped: false,
          async waitForReady() {},
          async stopAndWait() {
            b.stopped = true;
          },
        };
        return b;
      },
      createCompanion: (_s, b) => ({
        id: b.id,
        backendId: b.id,
        stopped: false,
        served: false,
        async serve() {},
        stop() {},
      }),
      destroyAllWindows: () => 0,
      clearRendererSessionData: async () => {},
      createMainWindow: async () => {
        windowCreateCalls += 1;
      },
      setResettingRenderer: () => {},
    });

    const b1 = await lifecycle.ensureBackend();
    await lifecycle.shutdown();
    await lifecycle.onSessionInvalidated({ reasonCode: 'session-invalid', retryable: false });

    expect(b1?.stopped).toBe(true);
    expect(backendSeq).toBe(1);
    expect(windowCreateCalls).toBe(0);
  });
});

describe('Overlay production build hygiene (scripts/nimi-build-overlay.mjs)', () => {
  it('cleans stale dist/renderer files, minifies, and emits zero shellVersion: "dev" under --production', async () => {
    const outDir = path.join(appRoot, 'dist', 'renderer');
    const staleFile = path.join(outDir, '_nimi', 'stale-artifact.txt');
    await mkdir(path.dirname(staleFile), { recursive: true });
    await writeFile(staleFile, 'stale', 'utf8');
    expect(existsSync(staleFile)).toBe(true);

    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_ENV;
    delete cleanEnv.NIMI_APP_PRODUCTION;

    const res = spawnSync(
      process.execPath,
      [path.join(appRoot, 'scripts', 'nimi-build-overlay.mjs'), '--production'],
      { cwd: appRoot, env: cleanEnv, encoding: 'utf8', windowsHide: true },
    );
    expect(res.status, res.stderr).toBe(0);

    // Stale artifact removed via rm(outDir, { recursive: true, force: true })
    expect(existsSync(staleFile)).toBe(false);

    const bundlePath = path.join(outDir, '_nimi', 'nimi-overlay.js');
    expect(existsSync(bundlePath)).toBe(true);
    const bundleText = await readFile(bundlePath, 'utf8');
    expect(bundleText).not.toContain('shellVersion:"dev"');
    expect(bundleText).not.toContain('shellVersion: "dev"');
    expect(bundleText).not.toContain('"shellVersion":"dev"');
    expect(bundleText).not.toContain('"shellVersion": "dev"');
    expect(bundleText).toContain('io.github.nimiplatform.einvault');
  });
});
