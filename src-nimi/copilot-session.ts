import type { EinVaultLiveSnapshot, EinVaultViewerSummary } from './pet-care-copilot.js';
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
  readonly viewerRole: EinVaultViewerSummary['role'] | null;
  readonly routePetId: string | null;
  readonly activePetIds: readonly string[];
  /** Empty string means all active pets. Null requires an explicit new selection. */
  readonly selectedPetId: string | null;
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
  const initialState: CopilotDrawerState = Object.freeze({
    authenticated: false,
    viewerUserId: null,
    viewerRole: null,
    routePetId: null,
    activePetIds: [],
    selectedPetId: null,
    prompt: '',
    outputText: '',
    outputBoundScope: null,
    activeRunId: null,
  });
  let state = initialState;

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
      if (!snapshot.authenticated || !snapshot.viewer) {
        return {
          accountChanged: true,
          petChanged: state.selectedPetId !== null,
          abortedRun: state.activeRunId !== null,
          state: setState(initialState),
        };
      }

      const { userId: nextViewerId, role } = snapshot.viewer;
      const accountChanged =
        state.authenticated && (state.viewerUserId !== nextViewerId || state.viewerRole !== role);
      const activeIds = new Set(snapshot.pets.filter((p) => p.isActive).map((p) => p.id));
      const routePetId = currentPathname === undefined
        ? state.routePetId
        : extractRouteCompanionId(currentPathname);

      let nextSelectedPetId = state.selectedPetId;
      if (accountChanged || activeIds.size === 0) {
        nextSelectedPetId = null;
      } else if (!state.authenticated || (routePetId && routePetId !== state.routePetId)) {
        // A route seeds a new view, never a refresh of a manually selected scope.
        nextSelectedPetId = routePetId ?? '';
      } else if (
        nextSelectedPetId === '' &&
        (state.activePetIds.length !== activeIds.size ||
          state.activePetIds.some((id) => !activeIds.has(id)))
      ) {
        nextSelectedPetId = null;
      }
      if (nextSelectedPetId && !activeIds.has(nextSelectedPetId)) {
        nextSelectedPetId = null;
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
        viewerRole: role,
        routePetId,
        activePetIds: [...activeIds],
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
      if (!state.authenticated || !snapshot.authenticated || state.selectedPetId === null) {
        return null;
      }
      const viewerId = snapshot.viewer?.userId ?? null;
      if (state.viewerUserId !== viewerId || state.viewerRole !== snapshot.viewer?.role) {
        return null;
      }
      const { selectedPetId } = state;
      if (!snapshot.pets.some((p) => p.isActive && (!selectedPetId || p.id === selectedPetId))) {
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
          selectedPetId: null,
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
