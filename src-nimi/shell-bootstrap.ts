import type { NimiShellElement } from '@nimiplatform/app-shell';
import { registerNimiShellElements } from '@nimiplatform/app-shell/runtime';

declare const __NIMI_APP_SHELL_BOOTSTRAP__: unknown;

export const EINVAULT_APP_ID = 'io.github.nimiplatform.einvault';

let initialized = false;

/**
 * Registers the native `<nimi-shell>` custom elements once, injects
 * `#nimi-shell-bootstrap` into `<head>`, and mounts a single empty
 * `<nimi-shell>` sibling on `document.body` outside EinVault's SvelteKit root.
 */
export function initNimiShellForEinVault(): NimiShellElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (!initialized) {
    initialized = true;

    if (
      !document.getElementById('nimi-shell-bootstrap')
      && typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined'
    ) {
      const script = document.createElement('script');
      script.type = 'application/json';
      script.id = 'nimi-shell-bootstrap';
      script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
      document.head.appendChild(script);
    }

    registerNimiShellElements();
  }

  let shell = document.querySelector('nimi-shell') as NimiShellElement | null;
  if (!shell && document.body) {
    shell = document.createElement('nimi-shell') as NimiShellElement;
    shell.setAttribute('app-id', EINVAULT_APP_ID);
    document.body.appendChild(shell);
  }
  return shell;
}
