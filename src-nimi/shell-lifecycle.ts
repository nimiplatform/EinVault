import type {
  NimiShellElement,
} from '@nimiplatform/app-shell';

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
}

export interface NimiShellLifecycleTransition {
  readonly state: NimiShellLifecycleState;
  readonly action: NimiLifecycleAction;
}

export interface NimiShellLifecycleCallbacks {
  readonly onTransition: (transition: NimiShellLifecycleTransition) => void;
}

/** Keep local pet data and prompt drafts through a connection loss. */
export function bindNimiShellLifecycle(
  shell: Pick<NimiShellElement, 'addEventListener' | 'removeEventListener' | 'snapshot'>,
  callbacks: NimiShellLifecycleCallbacks,
): () => void {
  let previous: NimiShellLifecycleState | undefined;
  let identityKey: string | null = null;

  const sync = () => {
    const { identity, runtime, revoked, issue, view } = shell.snapshot;
    const nextIdentity = identity.status === 'signed-in' ? identity.viewKey : null;
    const replaced = identityKey !== null && nextIdentity !== identityKey;
    identityKey = nextIdentity;
    const phase = revoked ? 'revoked'
      : identity.status === 'signed-out' ? 'signed-out'
      : view?.scope ? 'connected'
      : view ? 'transient-disconnect'
      : runtime.status === 'disconnected' && runtime.reason === 'manual-disconnect' ? 'manual-disconnect'
      : identity.status === 'checking' ? 'idle' : 'disconnected';
    const state: NimiShellLifecycleState = {
      phase, viewKey: revoked ? null : view?.viewKey ?? null,
      revocationLatched: revoked,
      revocationReasonCode: revoked ? issue?.reasonCode ?? null : null,
    };
    if (!replaced && previous?.phase === phase && previous.viewKey === state.viewKey) return;
    const action = revoked || phase === 'signed-out' || replaced ? 'clearPrivateState'
      : previous?.phase === 'connected' ? 'cancelInFlight' : 'keep';
    previous = state;
    callbacks.onTransition({ state, action });
  };
  shell.addEventListener('nimi:state-change', sync);
  shell.addEventListener('nimi:ready', sync);
  if (shell.snapshot) sync();
  return () => {
    shell.removeEventListener('nimi:state-change', sync);
    shell.removeEventListener('nimi:ready', sync);
  };
}
