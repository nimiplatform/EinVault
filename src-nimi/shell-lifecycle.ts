import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiShellElement,
  NimiShellEvents,
} from '@nimiplatform/app-shell';

/**
 * Canonical revocation reason codes emitted by `@nimiplatform/app-shell@0.27.0`.
 */
export const NIMI_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export type NimiLifecyclePhase =
  | 'idle'
  | 'connected'
  | 'transient-disconnect'
  | 'manual-disconnect'
  | 'disconnected'
  | 'signed-out'
  | 'revoked';

export type NimiLifecycleAction = 'keep' | 'cancelInFlight' | 'clearPrivateState';

export interface NimiShellLifecycleState {
  readonly phase: NimiLifecyclePhase;
  readonly viewKey: string | null;
  readonly revocationLatched: boolean;
  readonly revocationReasonCode: string | null;
  readonly hadPrivateSession: boolean;
}

export interface NimiShellLifecycleTransition {
  readonly state: NimiShellLifecycleState;
  readonly action: NimiLifecycleAction;
}

export interface ResolveUnifiedViewKeyInput {
  readonly eventViewKey?: string | null;
  readonly snapshot?: NimiAppSessionSnapshot | null;
  readonly scope?: NimiAppScope | null;
}

/**
 * Unified `viewKey` precedence for `@nimiplatform/app-shell@0.27.0`:
 *   `ev.detail.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`
 * Never reads `identity.viewKey` and never compares `scope.viewKey` (`connection-*`)
 * against `webView.viewKey` or `identity.viewKey`.
 */
export function resolveUnifiedViewKey(input: ResolveUnifiedViewKeyInput): string | null {
  const connectedScope =
    input.scope ??
    (input.snapshot?.runtime.status === 'connected' ? input.snapshot.runtime.scope : null);
  return input.eventViewKey ?? input.snapshot?.webView?.viewKey ?? connectedScope?.viewKey ?? null;
}

export function isRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return typeof reasonCode === 'string' && NIMI_REVOCATION_REASON_CODES.has(reasonCode);
}

export function isSnapshotRevoked(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  if (!snapshot) {
    return false;
  }
  return snapshot.pendingRevocation === true || isRevocationReasonCode(snapshot.issue?.reasonCode);
}

/**
 * True ONLY when the user explicitly signed out (`runtime.reason === 'signed-out'`)
 * with `pendingRevocation === false` and no revocation `issue.reasonCode`.
 */
export function isExplicitSignOutSnapshot(
  snapshot: NimiAppSessionSnapshot | null | undefined,
): boolean {
  if (!snapshot) {
    return false;
  }
  return (
    snapshot.identity.status === 'signed-out' &&
    snapshot.runtime.status === 'disconnected' &&
    snapshot.runtime.reason === 'signed-out' &&
    snapshot.pendingRevocation === false &&
    !isRevocationReasonCode(snapshot.issue?.reasonCode)
  );
}

export interface NimiShellLifecycleTracker {
  getState(): NimiShellLifecycleState;
  handleRevoked(detail: NimiShellEvents['nimi:revoked']['detail']): NimiShellLifecycleTransition;
  handleScopeChange(
    detail: NimiShellEvents['nimi:scope-change']['detail'],
    snapshot?: NimiAppSessionSnapshot | null,
  ): NimiShellLifecycleTransition;
  handleStateChange(snapshot: NimiAppSessionSnapshot): NimiShellLifecycleTransition;
}

export function createNimiShellLifecycleTracker(): NimiShellLifecycleTracker {
  let state: NimiShellLifecycleState = Object.freeze({
    phase: 'idle',
    viewKey: null,
    revocationLatched: false,
    revocationReasonCode: null,
    hadPrivateSession: false,
  });

  const commit = (
    next: NimiShellLifecycleState,
    action: NimiLifecycleAction,
  ): NimiShellLifecycleTransition => {
    state = Object.freeze(next);
    return { state, action };
  };

  return {
    getState: () => state,

    handleRevoked(detail) {
      return commit(
        {
          phase: 'revoked',
          viewKey: null,
          revocationLatched: true,
          revocationReasonCode: detail.reasonCode ?? state.revocationReasonCode,
          hadPrivateSession: false,
        },
        'clearPrivateState',
      );
    },

    handleScopeChange(detail, snapshot) {
      const nextViewKey = resolveUnifiedViewKey({
        eventViewKey: detail.viewKey,
        snapshot,
        scope: detail.scope,
      });

      // 1. Revocation-first: pendingRevocation, canonical reason code, or explicit revoked reason.
      if (detail.reason === 'revoked' || isSnapshotRevoked(snapshot)) {
        return commit(
          {
            phase: 'revoked',
            viewKey: null,
            revocationLatched: true,
            revocationReasonCode: snapshot?.issue?.reasonCode ?? state.revocationReasonCode,
            hadPrivateSession: false,
          },
          'clearPrivateState',
        );
      }

      // 2. Clean connected admission clears any prior revocation latch.
      if (detail.reason === 'connected' && detail.scope !== null) {
        return commit(
          {
            phase: 'connected',
            viewKey: nextViewKey,
            revocationLatched: false,
            revocationReasonCode: null,
            hadPrivateSession: true,
          },
          'keep',
        );
      }

      // 3. Sign-out: ONLY explicit `runtime.reason === 'signed-out'` (with no pending revocation
      //    and no revocation reason code) may clear an active revocation latch.
      if (detail.reason === 'signed-out') {
        if (isExplicitSignOutSnapshot(snapshot)) {
          return commit(
            {
              phase: 'signed-out',
              viewKey: null,
              revocationLatched: false,
              revocationReasonCode: null,
              hadPrivateSession: false,
            },
            'clearPrivateState',
          );
        }
        const preserveLatch = state.revocationLatched || state.hadPrivateSession;
        return commit(
          {
            phase: preserveLatch ? 'revoked' : 'signed-out',
            viewKey: null,
            revocationLatched: preserveLatch,
            revocationReasonCode: preserveLatch ? state.revocationReasonCode : null,
            hadPrivateSession: false,
          },
          'clearPrivateState',
        );
      }

      // 4. Retained transient disconnect preserves user drafts while canceling in-flight operations.
      if (detail.reason === 'transient-disconnect' && detail.retained) {
        if (state.revocationLatched) {
          return commit(
            {
              ...state,
              phase: 'revoked',
              viewKey: null,
            },
            'clearPrivateState',
          );
        }
        return commit(
          {
            ...state,
            phase: 'transient-disconnect',
            viewKey: nextViewKey,
          },
          'cancelInFlight',
        );
      }

      // 5. Manual disconnect cancels in-flight operations without forcing revocation.
      if (detail.reason === 'manual-disconnect') {
        if (state.revocationLatched) {
          return commit(
            {
              ...state,
              phase: 'revoked',
              viewKey: null,
            },
            'clearPrivateState',
          );
        }
        return commit(
          {
            ...state,
            phase: 'manual-disconnect',
            viewKey: nextViewKey,
          },
          'cancelInFlight',
        );
      }

      // 6. Non-retained session change / desktop webView === null disconnect.
      if (state.revocationLatched) {
        return commit(
          {
            ...state,
            phase: 'revoked',
            viewKey: null,
          },
          'clearPrivateState',
        );
      }

      return commit(
        {
          ...state,
          phase: 'disconnected',
          viewKey: nextViewKey,
          hadPrivateSession: false,
        },
        'clearPrivateState',
      );
    },

    handleStateChange(snapshot) {
      const nextViewKey = resolveUnifiedViewKey({ snapshot });

      // 1. Revocation-first: pendingRevocation or any of the 6 canonical revocation reason codes.
      if (isSnapshotRevoked(snapshot)) {
        return commit(
          {
            phase: 'revoked',
            viewKey: null,
            revocationLatched: true,
            revocationReasonCode: snapshot.issue?.reasonCode ?? state.revocationReasonCode,
            hadPrivateSession: false,
          },
          'clearPrivateState',
        );
      }

      // 2. Explicit sign-out is the ONLY signed-out path that clears revocationLatched.
      if (isExplicitSignOutSnapshot(snapshot)) {
        return commit(
          {
            phase: 'signed-out',
            viewKey: null,
            revocationLatched: false,
            revocationReasonCode: null,
            hadPrivateSession: false,
          },
          'clearPrivateState',
        );
      }

      // 3. Non-explicit identity: signed-out (same-tick unexpected sign-out where
      //    runtime.reason !== 'signed-out'): MUST preserve active revocationLatched!
      if (snapshot.identity.status === 'signed-out') {
        const preserveLatch = state.revocationLatched || state.hadPrivateSession;
        return commit(
          {
            phase: preserveLatch ? 'revoked' : 'signed-out',
            viewKey: null,
            revocationLatched: preserveLatch,
            revocationReasonCode: preserveLatch ? state.revocationReasonCode : null,
            hadPrivateSession: false,
          },
          'clearPrivateState',
        );
      }

      // 4. Clean connected session clears revocation latch.
      if (snapshot.identity.status === 'signed-in' && snapshot.runtime.status === 'connected') {
        return commit(
          {
            phase: 'connected',
            viewKey: nextViewKey,
            revocationLatched: false,
            revocationReasonCode: null,
            hadPrivateSession: true,
          },
          'keep',
        );
      }

      // 5. While revocation is latched, do not unlock on intermediate disconnected/checking states.
      if (state.revocationLatched) {
        return commit(
          {
            ...state,
            phase: 'revoked',
            viewKey: null,
          },
          'clearPrivateState',
        );
      }

      // 6. Manual disconnect.
      if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect') {
        return commit(
          {
            ...state,
            phase: 'manual-disconnect',
            viewKey: nextViewKey,
          },
          'cancelInFlight',
        );
      }

      // 7. Retained webView transient disconnect (only when webView !== null; keeps desktop
      //    webView === null consistent with same-tick nimi:scope-change!).
      if (snapshot.webView !== null && snapshot.runtime.status !== 'connected') {
        return commit(
          {
            ...state,
            phase: 'transient-disconnect',
            viewKey: nextViewKey,
          },
          'cancelInFlight',
        );
      }

      // 8. Desktop webView === null non-connected state (checking / connecting / disconnected).
      if (state.phase === 'idle' && snapshot.identity.status === 'checking') {
        return commit(
          {
            ...state,
            phase: 'idle',
            viewKey: nextViewKey,
          },
          'keep',
        );
      }

      return commit(
        {
          ...state,
          phase: state.phase === 'idle' ? 'idle' : 'disconnected',
          viewKey: nextViewKey,
        },
        state.phase === 'idle' ? 'keep' : 'cancelInFlight',
      );
    },
  };
}

export interface NimiShellLifecycleCallbacks {
  readonly onTransition: (transition: NimiShellLifecycleTransition) => void;
}

export function bindNimiShellLifecycle(
  shell: Pick<NimiShellElement, 'addEventListener' | 'removeEventListener' | 'snapshot'>,
  callbacks: NimiShellLifecycleCallbacks,
): () => void {
  const tracker = createNimiShellLifecycleTracker();

  const onRevoked = (event: Event): void => {
    const custom = event as NimiShellEvents['nimi:revoked'];
    callbacks.onTransition(tracker.handleRevoked(custom.detail ?? {}));
  };

  const onScopeChange = (event: Event): void => {
    const custom = event as NimiShellEvents['nimi:scope-change'];
    if (!custom.detail) return;
    callbacks.onTransition(tracker.handleScopeChange(custom.detail, shell.snapshot));
  };

  const onStateChange = (event: Event): void => {
    const custom = event as NimiShellEvents['nimi:state-change'];
    const snapshot = custom.detail?.snapshot ?? shell.snapshot;
    if (!snapshot) return;
    callbacks.onTransition(tracker.handleStateChange(snapshot));
  };

  shell.addEventListener('nimi:revoked', onRevoked);
  shell.addEventListener('nimi:scope-change', onScopeChange);
  shell.addEventListener('nimi:state-change', onStateChange);

  return () => {
    shell.removeEventListener('nimi:revoked', onRevoked);
    shell.removeEventListener('nimi:scope-change', onScopeChange);
    shell.removeEventListener('nimi:state-change', onStateChange);
  };
}
