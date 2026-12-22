import path from 'node:path';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, shell, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import { EinVaultBackend, isEinVaultApiPath } from './backend.js';
import { EinVaultPetsCompanion } from './pets-companion.js';
import { EinVaultElectronSessionLifecycle } from './session-lifecycle.js';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data, and temp to the Nimi-assigned Host profile before
// any session, window, or embedded EinVault SvelteKit server initializes.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.einvault';
const NATIVE_BUNDLE_IDENTIFIER = 'ai.nimi.apps.io.github.nimiplatform.einvault';
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(
  currentDir,
  process.platform === 'win32'
    ? 'app-icon.ico'
    : process.platform === 'darwin'
      ? 'app-icon-macos.png'
      : 'app-icon.png',
);
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) {
  throw new Error('Packaged App icon is missing.');
}
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'https://einvault.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];

let resettingRenderer = false;
let shutdownCompleted = false;
let sessionLifecycle:
  | EinVaultElectronSessionLifecycle<
      NimiElectronAppBusinessServices,
      EinVaultBackend,
      EinVaultPetsCompanion
    >
  | undefined;

app.setName('EinVault');
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}

const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: 'EinVault', version: '1.18.0' },
  allowedRendererUrls,
  app,
  titleBarStyle: 'native',
  menu: {
    buildFromTemplate: (template) => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]),
    setApplicationMenu: (menu) => Menu.setApplicationMenu(menu as Electron.Menu | null),
  },
});

protocol.registerSchemesAsPrivileged([
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);

function resolveStaticFileInside(baseDir: string, urlPathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) {
    return null;
  }
  const resolved = path.resolve(baseDir, `.${decoded}`);
  const normalizedBase = path.resolve(baseDir);
  const within = process.platform === 'win32'
    ? resolved.toLowerCase().startsWith(`${normalizedBase.toLowerCase()}${path.sep}`)
    : resolved.startsWith(`${normalizedBase}${path.sep}`);
  if (!within || !existsSync(resolved)) {
    return null;
  }
  try {
    return statSync(resolved).isFile() ? resolved : null;
  } catch {
    return null;
  }
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function buildProtocolCookieHeader(url: string, requestCookie: string | null): Promise<string> {
  const stored = await session.defaultSession.cookies.get({ url });
  const pairs = new Map<string, string>();
  for (const cookie of stored) {
    pairs.set(cookie.name, cookie.value);
  }
  if (requestCookie) {
    for (const part of requestCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) {
        const name = part.slice(0, idx).trim();
        const value = part.slice(idx + 1).trim();
        if (name && !pairs.has(name)) {
          pairs.set(name, value);
        }
      }
    }
  }
  return Array.from(pairs.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function persistProtocolSetCookies(originUrl: string, headers: Headers): Promise<void> {
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
    const first = parts.shift();
    if (!first) continue;
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name) continue;
    let cookiePath = '/';
    let httpOnly = false;
    let secure = originUrl.startsWith('https://');
    let sameSite: 'unspecified' | 'no_restriction' | 'lax' | 'strict' = 'lax';
    let expirationDate: number | undefined;
    let remove = false;
    for (const attr of parts) {
      const [rawKey, ...rest] = attr.split('=');
      const key = (rawKey ?? '').trim().toLowerCase();
      const val = rest.join('=').trim();
      if (key === 'path' && val) cookiePath = val;
      else if (key === 'httponly') httpOnly = true;
      else if (key === 'secure') secure = true;
      else if (key === 'samesite') {
        const lower = val.toLowerCase();
        if (lower === 'strict') sameSite = 'strict';
        else if (lower === 'none') sameSite = 'no_restriction';
        else sameSite = 'lax';
      } else if (key === 'max-age') {
        const secs = Number.parseInt(val, 10);
        if (Number.isFinite(secs)) {
          if (secs <= 0) remove = true;
          else expirationDate = Math.floor(Date.now() / 1000) + secs;
        }
      } else if (key === 'expires') {
        const ms = Date.parse(val);
        if (Number.isFinite(ms)) {
          if (ms <= Date.now()) remove = true;
          else expirationDate = Math.floor(ms / 1000);
        }
      }
    }
    if (remove || value === 'deleted') {
      await session.defaultSession.cookies.remove(originUrl, name).catch(() => {});
    } else {
      await session.defaultSession.cookies.set({
        url: originUrl,
        name,
        value,
        path: cookiePath,
        httpOnly,
        secure: originUrl.startsWith('https://') ? secure : false,
        sameSite,
        ...(expirationDate !== undefined ? { expirationDate } : {}),
      }).catch(() => {});
    }
  }
}

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) {
    app.dock?.setIcon(windowIcon);
  }

  const renderer = new URL(rendererUrl);

  const lifecycle = new EinVaultElectronSessionLifecycle<
    NimiElectronAppBusinessServices,
    EinVaultBackend,
    EinVaultPetsCompanion
  >({
    createBackend: () =>
      new EinVaultBackend({
        appRoot,
        userDataDir: app.getPath('userData'),
        packaged: IS_PRODUCTION_BUNDLE,
        rendererOrigin: renderer.origin,
        injectNimiOverlay: true,
      }),
    createCompanion: (services, activeBackend) =>
      new EinVaultPetsCompanion(services.integration, activeBackend),
    destroyAllWindows: () => {
      const windows = BrowserWindow.getAllWindows();
      for (const win of windows) {
        win.destroy();
      }
      return windows.length;
    },
    clearRendererSessionData: async () => {
      await session.defaultSession.clearStorageData({
        origin: renderer.origin,
        storages: ['cookies', 'localstorage', 'cachestorage'],
      });
    },
    createMainWindow: async () => {
      await createMainWindow();
    },
    setResettingRenderer: (active) => {
      resettingRenderer = active;
    },
    onBackendReady: (activeBackend) => {
      void activeBackend.waitForReady().then(
        (state) => {
          process.stdout.write(
            `[einvault-backend] Ready on ${state.baseUrl} (ORIGIN=${state.origin}, DB=${state.dbPath})\n`,
          );
        },
        (error: unknown) => {
          process.stderr.write(`[einvault-backend] ${error instanceof Error ? error.message : String(error)}\n`);
        },
      );
    },
    logError: (scope, error) => {
      process.stderr.write(`[${scope}] ${error instanceof Error ? error.message : String(error)}\n`);
    },
  });
  sessionLifecycle = lifecycle;

  const initialBackend = await lifecycle.ensureBackend();

  registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionReady: (services) => {
      void lifecycle.onSessionReady(services);
    },
    onSessionInvalidated: () => {
      void lifecycle.onSessionInvalidated();
    },
  });

  const overlayBaseDir = path.join(appRoot, 'dist', 'renderer');

  protocol.handle(renderer.protocol.slice(0, -1), async (request) => {
    const url = new URL(request.url);
    if (url.host !== renderer.host) {
      return new Response(null, { status: 403 });
    }

    const origin = request.headers.get('origin');
    const isCrossSite = (origin && origin !== renderer.origin)
      || request.headers.get('sec-fetch-site') === 'cross-site';
    const activeBackend = lifecycle.getBackend();

    // Internal same-origin live SQLite snapshot endpoint for the on-demand Pet Care Copilot drawer.
    // Strictly scoped to the authenticated EinVault user session and companion assignments.
    if (url.pathname === '/_nimi/api/pets/snapshot') {
      if (isCrossSite || request.method !== 'GET') {
        return new Response(null, { status: request.method !== 'GET' ? 405 : 403 });
      }
      if (!activeBackend) {
        return Response.json(
          { error: 'EinVault local SvelteKit + SQLite service is not running.' },
          { status: 503 },
        );
      }
      try {
        await activeBackend.waitForReady();
        const cookieHeader = await buildProtocolCookieHeader(request.url, request.headers.get('cookie'));
        const snapshot = activeBackend.getPetsStore().getLiveSnapshotForSession(cookieHeader);
        if (!snapshot.authenticated) {
          return Response.json(
            {
              error: snapshot.initialized
                ? 'Sign in to EinVault to access pet records.'
                : 'Complete EinVault setup and sign in to access pet records.',
              authenticated: false,
              initialized: snapshot.initialized,
            },
            {
              status: 401,
              headers: {
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
              },
            },
          );
        }
        return Response.json(snapshot, {
          status: 200,
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      } catch (error) {
        return Response.json(
          { error: error instanceof Error ? error.message : 'Unable to read live EinVault SQLite database.' },
          { status: 502 },
        );
      }
    }

    // Serve our on-demand Nimi Pet Care Copilot overlay assets under /_nimi/*
    if (url.pathname.startsWith('/_nimi/')) {
      if (developmentRendererUrl) {
        return net.fetch(request, { bypassCustomProtocolHandlers: true });
      }
      const overlayFile = resolveStaticFileInside(overlayBaseDir, url.pathname);
      if (overlayFile) {
        return net.fetch(pathToFileURL(overlayFile).href);
      }
      return new Response(null, { status: 404 });
    }

    if (isEinVaultApiPath(url.pathname) && isCrossSite) {
      return new Response(null, { status: 403 });
    }

    if (!activeBackend) {
      return Response.json(
        { error: 'EinVault local SvelteKit + SQLite service is not running.' },
        { status: 503 },
      );
    }

    try {
      const cookieHeader = await buildProtocolCookieHeader(request.url, request.headers.get('cookie'));
      const response = await activeBackend.proxyRequest(
        url.pathname,
        url.search,
        request,
        renderer.origin,
        cookieHeader || undefined,
      );
      await persistProtocolSetCookies(renderer.origin, response.headers);
      return response;
    } catch (error) {
      process.stderr.write(`[einvault-proxy] ${error instanceof Error ? error.message : String(error)}\n`);
      return Response.json(
        { error: 'EinVault local SvelteKit + SQLite service is starting or temporarily unavailable.' },
        { status: 503 },
      );
    }
  });

  if (initialBackend) {
    await initialBackend.waitForReady();
  }
  if (!lifecycle.isQuitting() && BrowserWindow.getAllWindows().length === 0) {
    await createMainWindow();
  }
  app.on('activate', () => {
    if (!lifecycle.isQuitting() && BrowserWindow.getAllWindows().length === 0) {
      void lifecycle.ensureBackend().then(() => createMainWindow());
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  const lifecycle = sessionLifecycle;
  if (!lifecycle || shutdownCompleted) {
    return;
  }
  event.preventDefault();
  void lifecycle.shutdown().finally(() => {
    shutdownCompleted = true;
    app.exit(0);
  });
});

async function createMainWindow(): Promise<void> {
  const renderer = new URL(rendererUrl);
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 480,
    minHeight: 600,
    title: 'EinVault',
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(win);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      if (
        !isAllowedElectronRendererUrl(url, allowedRendererUrls)
        || isEinVaultApiPath(parsed.pathname)
      ) {
        event.preventDefault();
        if (parsed.origin !== renderer.origin && isSafeExternalUrl(url)) {
          void shell.openExternal(url);
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  try {
    await win.loadURL(rendererUrl);
  } catch (error) {
    if (!win.isDestroyed()) {
      throw error;
    }
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) {
    return '';
  }
  if (values.length !== 1) {
    throw new Error('Nimi development renderer URL must be singular.');
  }
  const selected = values[0];
  if (!selected) {
    throw new Error('Nimi development renderer URL is missing.');
  }
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
