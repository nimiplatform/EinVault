import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { EinVaultPetsStore } from './pets-store.js';

export const NIMI_EINVAULT_API_PREFIX = '/_nimi/api/';

export function isEinVaultApiPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || pathname.startsWith(NIMI_EINVAULT_API_PREFIX);
}

export interface EinVaultHealthPayload {
  readonly status: string;
  readonly timestamp?: string;
  readonly woof?: string;
}

export interface EinVaultBackendOptions {
  readonly appRoot: string;
  readonly userDataDir: string;
  readonly packaged?: boolean;
  readonly rendererOrigin?: string;
  readonly injectNimiOverlay?: boolean;
  readonly nodeExecutable?: string;
  readonly startupTimeoutMs?: number;
}

export interface EinVaultReadyState {
  readonly port: number;
  readonly host: string;
  readonly baseUrl: string;
  readonly origin: string;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly runtimeRoot: string;
  readonly health: EinVaultHealthPayload;
}

const FORWARDED_REQUEST_HEADERS = [
  'content-type',
  'accept',
  'accept-language',
  'cookie',
  'origin',
  'referer',
  'authorization',
  'range',
  'if-none-match',
  'if-modified-since',
  'x-requested-with',
  'x-sveltekit-action',
] as const;

function getElectronResourcesPath(): string | null {
  const value = (process as NodeJS.Process & { readonly resourcesPath?: unknown }).resourcesPath;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function resolveEinVaultRuntimeRoot(appRoot: string, packaged: boolean): string {
  const resourcesPath = getElectronResourcesPath();
  if (packaged && resourcesPath) {
    const candidate = path.join(resourcesPath, 'einvault-runtime');
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return appRoot;
}

export function resolveFallbackNodeExecutable(packaged = false): string | null {
  if (!packaged) {
    const envBin = process.env.EINVAULT_NODE_BIN?.trim();
    if (envBin && existsSync(envBin)) {
      return envBin;
    }
  }
  const exeName = process.platform === 'win32' ? 'node.exe' : 'node';
  const pathEnv = process.env.PATH || process.env.Path || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const candidate = path.join(trimmed, exeName);
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'),
        path.join(home, 'AppData', 'Roaming', 'fnm', 'aliases', 'default', 'node.exe'),
        path.join(home, '.volta', 'bin', 'node.exe'),
        path.join(home, 'scoop', 'shims', 'node.exe'),
      ]
    : [
        '/opt/homebrew/bin/node',
        '/usr/local/bin/node',
        '/usr/bin/node',
        path.join(home, '.volta', 'bin', 'node'),
      ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function allocateLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string' || address.port <= 0) {
        server.close();
        reject(new Error('Failed to allocate loopback port for EinVault server.'));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

async function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    throw signal.reason ?? new Error('Aborted');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function extractCspNonce(cspHeader: string | null, html: string): string | null {
  if (cspHeader) {
    const headerMatch = /'nonce-([^']+)'/i.exec(cspHeader);
    if (headerMatch?.[1]) {
      return headerMatch[1];
    }
  }
  const htmlMatch = /<script\b[^>]*\bnonce="([^"]+)"/i.exec(html);
  return htmlMatch?.[1] ?? null;
}

export function appendNimiAssetSchemeToCsp(cspHeader: string): string {
  let result = cspHeader;
  for (const directive of ['img-src', 'media-src'] as const) {
    const re = new RegExp(`(${directive}\\b[^;]*)`, 'i');
    result = result.replace(re, (_m, captured: string) =>
      captured.includes('nimi-app-asset:') ? captured : `${captured} nimi-app-asset:`,
    );
  }
  return result;
}

export function injectNimiOverlayIntoHtml(html: string, nonce: string | null = null): string {
  if (html.includes('/_nimi/nimi-overlay.js')) {
    return html;
  }
  const escapedNonce = nonce ? nonce.replace(/[^A-Za-z0-9+/=_-]/g, '') : '';
  const nonceAttr = escapedNonce ? ` nonce="${escapedNonce}"` : '';
  const cssTag = '<link rel="stylesheet" href="/_nimi/nimi-overlay.css">';
  const scriptTag = `<script type="module"${nonceAttr} src="/_nimi/nimi-overlay.js"></script>`;

  let updated = html;
  if (/<\/head>/i.test(updated)) {
    updated = updated.replace(/<\/head>/i, `  ${cssTag}\n</head>`);
  } else {
    updated = `${cssTag}\n${updated}`;
  }

  if (/<\/body>/i.test(updated)) {
    updated = updated.replace(/<\/body>/i, `  ${scriptTag}\n</body>`);
  } else {
    updated = `${updated}\n${scriptTag}`;
  }
  return updated;
}

export class EinVaultBackend {
  private child?: ChildProcessWithoutNullStreams;
  private childExitPromise?: Promise<void>;
  private readonly lifetime = new AbortController();
  private readonly runtimeRoot: string;
  private readonly dataDir: string;
  private readonly dbPath: string;
  private readonly petsStore: EinVaultPetsStore;
  private readonly injectNimiOverlay: boolean;
  private readonly startupTimeoutMs: number;
  private readonly ready: Promise<EinVaultReadyState>;
  private readyState?: EinVaultReadyState;
  private stopped = false;

  constructor(private readonly options: EinVaultBackendOptions) {
    this.runtimeRoot = resolveEinVaultRuntimeRoot(options.appRoot, Boolean(options.packaged));
    this.dataDir = path.join(options.userDataDir, 'einvault-data');
    this.dbPath = path.join(this.dataDir, 'einvault.db');
    this.petsStore = new EinVaultPetsStore(this.dbPath);
    this.injectNimiOverlay = options.injectNimiOverlay ?? true;
    this.startupTimeoutMs = options.startupTimeoutMs ?? 30_000;

    this.ready = this.start();
    this.ready.catch(() => {
      void this.stopAndWait();
    });
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getDbPath(): string {
    return this.dbPath;
  }

  getPetsStore(): EinVaultPetsStore {
    return this.petsStore;
  }

  getChildPid(): number | null {
    return this.child?.pid ?? null;
  }

  getCurrentState(): EinVaultReadyState | null {
    return this.readyState ?? null;
  }

  private async start(): Promise<EinVaultReadyState> {
    const serveEntry = path.join(this.runtimeRoot, 'serve.js');
    const builtEntry = path.join(this.runtimeRoot, 'build', 'index.js');
    const migrationsDir = path.join(this.runtimeRoot, 'drizzle');

    if (!existsSync(serveEntry) || !existsSync(builtEntry)) {
      throw new Error(
        `EinVault built SvelteKit server not found at ${builtEntry}. Run "pnpm run build:server" first.`,
      );
    }
    if (!existsSync(migrationsDir)) {
      throw new Error(`EinVault Drizzle migrations directory not found at ${migrationsDir}.`);
    }

    await mkdir(this.dataDir, { recursive: true, mode: 0o700 });
    await mkdir(path.join(this.dataDir, 'uploads'), { recursive: true, mode: 0o700 });
    await mkdir(path.join(this.dataDir, 'documents'), { recursive: true, mode: 0o700 });
    this.lifetime.signal.throwIfAborted();

    const port = await allocateLoopbackPort();
    this.lifetime.signal.throwIfAborted();

    const host = `127.0.0.1:${port}`;
    const baseUrl = `http://${host}`;
    const origin = this.options.rendererOrigin?.trim() || baseUrl;

    const packaged = Boolean(this.options.packaged);
    const nodeOverride = packaged ? undefined : this.options.nodeExecutable;
    const useRunAsNode = !nodeOverride && Boolean(process.versions.electron);
    const nodeExec = nodeOverride || process.execPath;

    const childEnv: Record<string, string | undefined> = {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: origin,
      DATABASE_URL: this.dbPath,
      BODY_SIZE_LIMIT: '104857600',
      DEMO_MODE: 'false',
      // better-sqlite3 v13 and sharp both use N-API, so Electron's embedded Node
      // runtime executes the real upstream EinVault server with zero external node.exe.
      ...(useRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    };

    const child = spawn(nodeExec, [serveEntry], {
      cwd: this.runtimeRoot,
      stdio: 'pipe',
      windowsHide: true,
      env: childEnv,
    });
    this.child = child;

    let outputTail = '';
    const appendOutput = (chunk: Buffer): void => {
      outputTail = `${outputTail}${chunk.toString('utf8')}`.slice(-8192);
    };
    child.stdout.on('data', appendOutput);
    child.stderr.on('data', appendOutput);

    let exitedReason = '';
    this.childExitPromise = new Promise<void>((resolve) => {
      child.once('error', (error) => {
        exitedReason = `Failed to spawn EinVault server (${nodeExec}): ${error.message}`;
        resolve();
      });
      child.once('exit', (code, signal) => {
        exitedReason = `EinVault server exited (${signal || `code ${String(code)}`}). ${outputTail.trim()}`;
        resolve();
      });
    });

    const health = await this.waitForHealth(baseUrl, () => exitedReason);
    const state: EinVaultReadyState = {
      port,
      host,
      baseUrl,
      origin,
      dataDir: this.dataDir,
      dbPath: this.dbPath,
      runtimeRoot: this.runtimeRoot,
      health,
    };
    this.readyState = state;
    return state;
  }

  private async waitForHealth(
    baseUrl: string,
    getExitedReason: () => string,
  ): Promise<EinVaultHealthPayload> {
    const deadline = Date.now() + this.startupTimeoutMs;
    let lastError = 'EinVault server did not respond in time.';

    while (Date.now() < deadline) {
      this.lifetime.signal.throwIfAborted();
      const exited = getExitedReason();
      if (exited) {
        throw new Error(exited);
      }

      try {
        const resp = await fetch(`${baseUrl}/api/health`, {
          method: 'GET',
          signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(2_500)]),
        });
        if (resp.ok) {
          const payload = (await resp.json()) as Partial<EinVaultHealthPayload>;
          if (payload?.status === 'ok') {
            return {
              status: payload.status,
              ...(typeof payload.timestamp === 'string' ? { timestamp: payload.timestamp } : {}),
              ...(typeof payload.woof === 'string' ? { woof: payload.woof } : {}),
            };
          }
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }

      await delay(150, this.lifetime.signal);
    }

    throw new Error(`EinVault server startup timed out after ${this.startupTimeoutMs}ms: ${lastError}`);
  }

  async waitForReady(): Promise<EinVaultReadyState> {
    return this.ready;
  }

  async checkLiveHealth(signal?: AbortSignal): Promise<EinVaultHealthPayload> {
    const state = await this.ready;
    const reqSignal = signal
      ? AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(5_000)])
      : AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(5_000)]);
    const resp = await fetch(`${state.baseUrl}/api/health`, {
      method: 'GET',
      signal: reqSignal,
    });
    if (!resp.ok) {
      throw new Error(`EinVault /api/health returned HTTP ${resp.status}.`);
    }
    const payload = (await resp.json()) as Partial<EinVaultHealthPayload>;
    if (payload?.status !== 'ok') {
      throw new Error('EinVault /api/health reported unhealthy status.');
    }
    return {
      status: payload.status,
      ...(typeof payload.timestamp === 'string' ? { timestamp: payload.timestamp } : {}),
      ...(typeof payload.woof === 'string' ? { woof: payload.woof } : {}),
    };
  }

  async proxyRequest(
    pathname: string,
    search: string,
    request: Request,
    rendererOrigin: string,
    cookieHeader?: string,
  ): Promise<Response> {
    const state = await this.ready;
    const signal = AbortSignal.any([request.signal, this.lifetime.signal]);
    signal.throwIfAborted();

    const targetUrl = new URL(state.baseUrl);
    targetUrl.pathname = pathname;
    targetUrl.search = search;

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) {
        headers.set(name, value);
      }
    }
    if (cookieHeader) {
      headers.set('cookie', cookieHeader);
    }
    if (rendererOrigin.startsWith('https://')) {
      headers.set('x-forwarded-proto', 'https');
    }
    if (!headers.has('origin') && request.method !== 'GET' && request.method !== 'HEAD') {
      headers.set('origin', rendererOrigin);
    }

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      ...(hasBody ? { body: request.body, duplex: 'half' } : {}),
      signal,
      redirect: 'manual',
    } as RequestInit);

    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete('content-encoding');
    responseHeaders.delete('content-length');
    responseHeaders.delete('transfer-encoding');

    // Rewrite absolute loopback redirect locations back onto the renderer origin.
    const location = responseHeaders.get('location');
    if (location && location.startsWith(state.baseUrl)) {
      responseHeaders.set('location', `${rendererOrigin}${location.slice(state.baseUrl.length)}`);
    }

    const contentType = responseHeaders.get('content-type') || '';
    const isHtmlDocument =
      this.injectNimiOverlay
      && request.method === 'GET'
      && upstream.status === 200
      && contentType.toLowerCase().includes('text/html');

    if (isHtmlDocument) {
      const rawHtml = await upstream.text();
      const csp = responseHeaders.get('content-security-policy');
      const nonce = extractCspNonce(csp, rawHtml);
      if (csp) {
        responseHeaders.set('content-security-policy', appendNimiAssetSchemeToCsp(csp));
      }
      const injectedHtml = injectNimiOverlayIntoHtml(rawHtml, nonce);
      return new Response(injectedHtml, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  stop(): void {
    void this.stopAndWait();
  }

  async stopAndWait(): Promise<void> {
    if (this.stopped) {
      await this.childExitPromise?.catch(() => undefined);
      return;
    }
    this.stopped = true;
    if (!this.lifetime.signal.aborted) {
      this.lifetime.abort();
    }
    this.readyState = undefined;

    const child = this.child;
    const exitPromise = this.childExitPromise;
    this.child = undefined;

    if (!child || child.exitCode !== null || child.signalCode !== null) {
      await exitPromise?.catch(() => undefined);
      return;
    }

    const pid = child.pid;
    try {
      child.kill(process.platform === 'win32' ? undefined : 'SIGTERM');
    } catch {
      // Ignore already-exited process.
    }

    if (exitPromise) {
      let exited = false;
      await Promise.race([
        exitPromise.then(() => {
          exited = true;
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 2_500)),
      ]);

      if (!exited && pid) {
        if (process.platform === 'win32') {
          try {
            spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
              stdio: 'ignore',
              windowsHide: true,
            });
          } catch {
            // Fall through to SIGKILL attempt.
          }
        }
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore already-exited process.
        }
        await Promise.race([
          exitPromise,
          new Promise<void>((resolve) => setTimeout(resolve, 2_500)),
        ]);
      }
    }
  }
}
