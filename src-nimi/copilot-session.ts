import type { EinVaultLiveSnapshot } from './pet-care-copilot.js';
import type { NimiLifecycleAction } from './shell-lifecycle.js';

const RESERVED_TOP_LEVEL_SEGMENTS = new Set([
  'setup',
  'auth',
  'admin',
  'care',
  'companions',
  'settings',
  'api',
  '_nimi',
  '2fa-setup',
  'search',
  'overview',
  'calendar',
]);

/**
 * Extracts a companion ID from an EinVault page pathname (`/<companionId>/...` or
 * `/care/<companionId>/...`) while ignoring reserved non-companion routes.
 */
export function extractRouteCompanionId(pathname: string): string | null {
  const segments = pathname
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  if (segments.length === 0) {
    return null;
  }
  if (segments[0] === 'care') {
    const candidate = segments[1] ?? '';
    if (!candidate || candidate === 'settings') {
      return null;
    }
    return candidate;
  }
  const first = segments[0] ?? '';
  if (!first || RESERVED_TOP_LEVEL_SEGMENTS.has(first)) {
    return null;
  }
  return first;
}

export interface CopilotOutputBinding {
  readonly accountId: string | null;
  readonly petId: string;
}

export interface CopilotDrawerState {
  readonly authenticated: boolean;
  readonly viewerUserId: string | null;
  readonly selectedPetId: string;
  readonly prompt: string;
  readonly outputText: string;
  readonly outputBoundScope: CopilotOutputBinding | null;
  readonly activeRunId: number | null;
}

export interface CopilotActiveRunToken {
  readonly runId: number;
  readonly accountId: string | null;
  readonly petId: string;
}

export interface CopilotSnapshotApplyResult {
  readonly accountChanged: boolean;
  readonly petChanged: boolean;
  readonly abortedRun: boolean;
  readonly state: CopilotDrawerState;
}

export interface CopilotDrawerController {
  getState(): CopilotDrawerState;
  setPrompt(prompt: string): CopilotDrawerState;
  applySnapshot(
    snapshot: EinVaultLiveSnapshot,
    currentPathname?: string,
  ): CopilotSnapshotApplyResult;
  selectPet(nextPetId: string): {
    readonly changed: boolean;
    readonly abortedRun: boolean;
    readonly state: CopilotDrawerState;
  };
  beginRun(snapshot: EinVaultLiveSnapshot): CopilotActiveRunToken | null;
  acceptDelta(token: CopilotActiveRunToken, text: string): boolean;
  completeRun(token: CopilotActiveRunToken, finalText: string): boolean;
  endRun(token: CopilotActiveRunToken): void;
  applyShellLifecycleAction(action: NimiLifecycleAction): {
    readonly abortedRun: boolean;
    readonly clearedPrivateState: boolean;
    readonly state: CopilotDrawerState;
  };
}

/**
 * Pure state coordinator for the read-only Pet Care Copilot preview drawer.
 *
 * Ownership & safety guarantees:
 * - Switching EinVault accounts or signing out wipes private prompt drafts,
 *   ephemeral AI preview text, and invalidates any in-flight generation.
 * - Switching pets clears AI preview text bound to the prior pet and rejects
 *   any late deltas/completions from the superseded pet scope.
 * - Exposes zero persistence/mutation operations: uncommitted AI analysis is
 *   strictly ephemeral preview state and can never auto-save a care record.
 */
export function createCopilotDrawerController(): CopilotDrawerController {
  let runSeq = 0;
  let state: CopilotDrawerState = Object.freeze({
    authenticated: false,
    viewerUserId: null,
    selectedPetId: '',
    prompt: '',
    outputText: '',
    outputBoundScope: null,
    activeRunId: null,
  });

  const setState = (next: CopilotDrawerState): CopilotDrawerState => {
    state = Object.freeze(next);
    return state;
  };

  const tokenStillMatches = (token: CopilotActiveRunToken): boolean =>
    state.authenticated &&
    state.activeRunId === token.runId &&
    state.viewerUserId === token.accountId &&
    state.selectedPetId === token.petId;

  return {
    getState: () => state,

    setPrompt(prompt) {
      return setState({ ...state, prompt });
    },

    applySnapshot(snapshot, currentPathname) {
      const nextViewerId = snapshot.authenticated ? (snapshot.viewer?.userId ?? null) : null;
      const accountChanged =
        !snapshot.authenticated ||
        (state.viewerUserId !== null && state.viewerUserId !== nextViewerId);

      if (!snapshot.authenticated) {
        const hadRun = state.activeRunId !== null;
        runSeq += 1;
        setState({
          authenticated: false,
          viewerUserId: null,
          selectedPetId: '',
          prompt: '',
          outputText: '',
          outputBoundScope: null,
          activeRunId: null,
        });
        return {
          accountChanged: true,
          petChanged: state.selectedPetId !== '',
          abortedRun: hadRun,
          state,
        };
      }

      const activePets = snapshot.pets.filter((p) => p.isActive);
      const activeIds = new Set(activePets.map((p) => p.id));
      const routePetId = currentPathname ? extractRouteCompanionId(currentPathname) : null;

      let nextSelectedPetId = accountChanged ? '' : state.selectedPetId;
      if (routePetId && activeIds.has(routePetId)) {
        nextSelectedPetId = routePetId;
      } else if (nextSelectedPetId && !activeIds.has(nextSelectedPetId)) {
        nextSelectedPetId = '';
      }

      const petChanged = nextSelectedPetId !== state.selectedPetId;
      const mustInvalidateOutput =
        accountChanged ||
        petChanged ||
        (state.outputBoundScope !== null &&
          (state.outputBoundScope.accountId !== nextViewerId ||
            state.outputBoundScope.petId !== nextSelectedPetId));

      const abortedRun = (accountChanged || petChanged) && state.activeRunId !== null;
      if (abortedRun) {
        runSeq += 1;
      }

      setState({
        authenticated: true,
        viewerUserId: nextViewerId,
        selectedPetId: nextSelectedPetId,
        prompt: accountChanged ? '' : state.prompt,
        outputText: mustInvalidateOutput ? '' : state.outputText,
        outputBoundScope: mustInvalidateOutput ? null : state.outputBoundScope,
        activeRunId: abortedRun ? null : state.activeRunId,
      });

      return { accountChanged, petChanged, abortedRun, state };
    },

    selectPet(nextPetId) {
      const normalized = nextPetId.trim();
      if (normalized === state.selectedPetId) {
        return { changed: false, abortedRun: false, state };
      }
      const abortedRun = state.activeRunId !== null;
      if (abortedRun) {
        runSeq += 1;
      }
      setState({
        ...state,
        selectedPetId: normalized,
        outputText: '',
        outputBoundScope: null,
        activeRunId: null,
      });
      return { changed: true, abortedRun, state };
    },

    beginRun(snapshot) {
      if (!snapshot.authenticated) {
        return null;
      }
      const viewerId = snapshot.viewer?.userId ?? null;
      if (state.viewerUserId !== viewerId) {
        return null;
      }
      if (state.selectedPetId && !snapshot.pets.some((p) => p.id === state.selectedPetId)) {
        return null;
      }
      const runId = ++runSeq;
      const token: CopilotActiveRunToken = Object.freeze({
        runId,
        accountId: viewerId,
        petId: state.selectedPetId,
      });
      setState({
        ...state,
        activeRunId: runId,
        outputText: '',
        outputBoundScope: Object.freeze({ accountId: viewerId, petId: state.selectedPetId }),
      });
      return token;
    },

    acceptDelta(token, text) {
      if (!tokenStillMatches(token)) {
        return false;
      }
      setState({
        ...state,
        outputText: text,
        outputBoundScope: Object.freeze({ accountId: token.accountId, petId: token.petId }),
      });
      return true;
    },

    completeRun(token, finalText) {
      if (!tokenStillMatches(token)) {
        return false;
      }
      setState({
        ...state,
        outputText: finalText,
        outputBoundScope: Object.freeze({ accountId: token.accountId, petId: token.petId }),
        activeRunId: null,
      });
      return true;
    },

    endRun(token) {
      if (state.activeRunId === token.runId) {
        setState({ ...state, activeRunId: null });
      }
    },

    applyShellLifecycleAction(action) {
      if (action === 'keep') {
        return { abortedRun: false, clearedPrivateState: false, state };
      }
      const abortedRun = state.activeRunId !== null;
      if (abortedRun) {
        runSeq += 1;
      }
      if (action === 'clearPrivateState') {
        setState({
          ...state,
          prompt: '',
          outputText: '',
          outputBoundScope: null,
          activeRunId: null,
        });
        return { abortedRun, clearedPrivateState: true, state };
      }
      // `cancelInFlight` (e.g., transient disconnect with retained: true):
      // stop active stream while preserving user prompt draft and viewed scope.
      setState({
        ...state,
        activeRunId: null,
      });
      return { abortedRun, clearedPrivateState: false, state };
    },
  };
}
