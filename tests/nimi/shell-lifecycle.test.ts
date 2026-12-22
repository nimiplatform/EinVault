import { describe, expect, it } from 'vitest';
import type { NimiAppScope, NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  bindNimiShellLifecycle,
  createNimiShellLifecycleTracker,
  isExplicitSignOutSnapshot,
  isSnapshotRevoked,
  NIMI_REVOCATION_REASON_CODES,
  resolveUnifiedViewKey,
  type NimiShellLifecycleTransition,
} from '../../src-nimi/shell-lifecycle.js';
import {
  createCopilotDrawerController,
  extractRouteCompanionId,
} from '../../src-nimi/copilot-session.js';
import {
  fetchLivePetSnapshot,
  runPetCareCopilotStream,
  type EinVaultLiveSnapshot,
} from '../../src-nimi/pet-care-copilot.js';

function makeScope(viewKey: string): NimiAppScope {
  return {
    viewKey,
    signal: new AbortController().signal,
    features: { modelSettings: true } as NimiAppScope['features'],
    client: {} as NimiAppScope['client'],
  };
}

function makeSnapshot(overrides: Partial<NimiAppSessionSnapshot> = {}): NimiAppSessionSnapshot {
  return {
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    webView: null,
    ...overrides,
  };
}

function makePetSnapshot(
  viewerUserId: string,
  username: string,
  pets: Array<{ id: string; name: string }>,
): EinVaultLiveSnapshot {
  return {
    asOf: '2026-04-15T12:00:00.000Z',
    initialized: true,
    authenticated: true,
    viewer: {
      userId: viewerUserId,
      username,
      displayName: username,
      role: 'admin',
    },
    userCount: 1,
    petCount: pets.length,
    activePetCount: pets.length,
    pets: pets.map((p) => ({
      id: p.id,
      name: p.name,
      species: 'dog',
      breed: null,
      dob: null,
      dobApproximate: false,
      homecomingDate: null,
      sex: null,
      weightUnit: 'lbs',
      microchip: null,
      bio: null,
      feedingSchedule: null,
      walkSchedule: null,
      medicationSchedule: null,
      vetName: null,
      vetPhone: null,
      vetClinic: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      isActive: true,
      archivedAt: null,
      latestWeight: null,
      activeMedicationCount: 0,
      openReminderCount: 0,
      vaccinationCount: 0,
      recentHealthEventTitle: null,
      recentHealthEventAt: null,
    })),
    healthEvents: [],
    medications: [],
    weights: [],
    reminders: [],
    dailyLogs: [],
    journalEntries: [],
    notes: [],
  };
}

describe('Desktop app-shell@0.27.0 lifecycle tracker', () => {
  it('uses unified viewKey precedence without reading identity.viewKey or comparing scope vs webView', () => {
    const scope = makeScope('connection-7');
    const signedInDesktop = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-1' },
        viewKey: 'identity-99',
        signal: new AbortController().signal,
      },
      runtime: { status: 'connected', scope },
      webView: null,
    });

    // Event detail wins first
    expect(
      resolveUnifiedViewKey({
        eventViewKey: 'web-view-1',
        snapshot: signedInDesktop,
        scope,
      }),
    ).toBe('web-view-1');

    // Snapshot webView wins over scope.viewKey when eventViewKey is nullish
    const withWebView = makeSnapshot({
      ...signedInDesktop,
      webView: { viewKey: 'web-view-2', scope },
    });
    expect(resolveUnifiedViewKey({ eventViewKey: null, snapshot: withWebView, scope })).toBe(
      'web-view-2',
    );

    // Desktop webView === null falls back to scope.viewKey (never identity.viewKey)
    expect(resolveUnifiedViewKey({ eventViewKey: null, snapshot: signedInDesktop, scope })).toBe(
      'connection-7',
    );
    expect(resolveUnifiedViewKey({ snapshot: signedInDesktop })).toBe('connection-7');

    // Signed-in disconnected desktop (webView === null) resolves null, NOT identity.viewKey!
    const disconnectedDesktop = makeSnapshot({
      identity: signedInDesktop.identity,
      runtime: { status: 'disconnected' },
      webView: null,
    });
    expect(resolveUnifiedViewKey({ snapshot: disconnectedDesktop })).toBeNull();
  });

  it('recognizes pendingRevocation and all 6 canonical @nimiplatform/app-shell@0.27.0 REVOCATION_REASON_CODES', () => {
    const canonicalCodes = [
      'RUNTIME_CLIENT_SOURCE_PAUSED',
      'RUNTIME_CLIENT_NOT_ADMITTED',
      'SOURCE_NOT_ALLOWED',
      'RUNTIME_CLIENT_CONTEXT_INVALID',
      'PRIMARY_RUNTIME_BINDING_CHANGED',
      'RUNTIME_CLIENT_SOURCE_CHANGED',
    ];
    expect(NIMI_REVOCATION_REASON_CODES.size).toBe(6);

    for (const reasonCode of canonicalCodes) {
      expect(NIMI_REVOCATION_REASON_CODES.has(reasonCode)).toBe(true);
      const snap = makeSnapshot({
        issue: { area: 'runtime', message: 'revoked', reasonCode },
      });
      expect(isSnapshotRevoked(snap)).toBe(true);

      const tracker = createNimiShellLifecycleTracker();
      const t = tracker.handleStateChange(snap);
      expect(t.state.revocationLatched).toBe(true);
      expect(t.state.phase).toBe('revoked');
      expect(t.state.revocationReasonCode).toBe(reasonCode);
      expect(t.action).toBe('clearPrivateState');
    }

    expect(isSnapshotRevoked(makeSnapshot({ pendingRevocation: true }))).toBe(true);
  });

  it('preserves active revocationLatched on non-explicit identity: signed-out and ONLY clears on explicit runtime.reason === signed-out', () => {
    const tracker = createNimiShellLifecycleTracker();
    const scope = makeScope('connection-1');
    const signedInIdentity = {
      status: 'signed-in' as const,
      user: { displayName: 'Alice', accountId: 'acc-1' },
      viewKey: 'identity-1',
      signal: new AbortController().signal,
    };

    // 1. Connect on desktop (webView === null)
    const connectedSnap = makeSnapshot({
      identity: signedInIdentity,
      runtime: { status: 'connected', scope },
      webView: null,
    });
    const tScopeConn = tracker.handleScopeChange(
      { scope, viewKey: scope.viewKey, retained: false, reason: 'connected' },
      connectedSnap,
    );
    const tStateConn = tracker.handleStateChange(connectedSnap);
    expect(tScopeConn.state.phase).toBe('connected');
    expect(tScopeConn.state.viewKey).toBe('connection-1');
    expect(tStateConn.state.phase).toBe('connected');
    expect(tStateConn.state.viewKey).toBe('connection-1');

    // 2. Revocation triggers latch
    const tRevoked = tracker.handleRevoked({ reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' });
    expect(tRevoked.state.revocationLatched).toBe(true);
    expect(tRevoked.state.phase).toBe('revoked');
    expect(tRevoked.action).toBe('clearPrivateState');

    // 3. Same-tick non-explicit `identity: signed-out` (runtime.reason !== 'signed-out') MUST preserve revocationLatched!
    const unexpectedSignOutSnap = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected' }, // no reason: 'signed-out'!
      pendingRevocation: false,
      issue: null,
      webView: null,
    });
    expect(isExplicitSignOutSnapshot(unexpectedSignOutSnap)).toBe(false);

    const tScopeUnexpected = tracker.handleScopeChange(
      { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
      unexpectedSignOutSnap,
    );
    expect(tScopeUnexpected.state.revocationLatched).toBe(true);
    expect(tScopeUnexpected.state.phase).toBe('revoked');

    const tStateUnexpected = tracker.handleStateChange(unexpectedSignOutSnap);
    expect(tStateUnexpected.state.revocationLatched).toBe(true);
    expect(tStateUnexpected.state.phase).toBe('revoked');
    expect(tStateUnexpected.state.viewKey).toBeNull();

    // 4. Explicit runtime.reason === 'signed-out' STILL blocked if pendingRevocation === true
    const explicitWhilePending = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      pendingRevocation: true,
      issue: null,
      webView: null,
    });
    expect(isExplicitSignOutSnapshot(explicitWhilePending)).toBe(false);
    expect(tracker.handleStateChange(explicitWhilePending).state.revocationLatched).toBe(true);

    // 5. Explicit runtime.reason === 'signed-out' STILL blocked if revocation issue.reasonCode present
    const explicitWithRevocationIssue = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      pendingRevocation: false,
      issue: {
        area: 'runtime',
        message: 'not admitted',
        reasonCode: 'RUNTIME_CLIENT_NOT_ADMITTED',
      },
      webView: null,
    });
    expect(isExplicitSignOutSnapshot(explicitWithRevocationIssue)).toBe(false);
    expect(tracker.handleStateChange(explicitWithRevocationIssue).state.revocationLatched).toBe(
      true,
    );

    // 6. Clean explicit sign-out (`runtime.reason === 'signed-out'`, `pendingRevocation === false`, no revocation issue)
    //    CLEARS revocationLatched consistently across scope-change + state-change!
    const cleanExplicitSignOut = makeSnapshot({
      identity: { status: 'signed-out' },
      runtime: { status: 'disconnected', reason: 'signed-out' },
      pendingRevocation: false,
      issue: null,
      webView: null,
    });
    expect(isExplicitSignOutSnapshot(cleanExplicitSignOut)).toBe(true);
    const tScopeExplicit = tracker.handleScopeChange(
      { scope: null, viewKey: null, retained: false, reason: 'signed-out' },
      cleanExplicitSignOut,
    );
    const tStateExplicit = tracker.handleStateChange(cleanExplicitSignOut);
    expect(tScopeExplicit.state.revocationLatched).toBe(false);
    expect(tScopeExplicit.state.phase).toBe('signed-out');
    expect(tStateExplicit.state.revocationLatched).toBe(false);
    expect(tStateExplicit.state.phase).toBe('signed-out');
    expect(tStateExplicit.state.viewKey).toBeNull();
  });

  it('keeps desktop webView === null consistent across nimi:scope-change and same-tick nimi:state-change', () => {
    const tracker = createNimiShellLifecycleTracker();
    const scope = makeScope('connection-3');
    const signedInIdentity = {
      status: 'signed-in' as const,
      user: { displayName: 'Alice', accountId: 'acc-1' },
      viewKey: 'identity-2',
      signal: new AbortController().signal,
    };

    // Connect on desktop
    const connSnap = makeSnapshot({
      identity: signedInIdentity,
      runtime: { status: 'connected', scope },
      webView: null,
    });
    const c1 = tracker.handleScopeChange(
      { scope, viewKey: 'connection-3', retained: false, reason: 'connected' },
      connSnap,
    );
    const c2 = tracker.handleStateChange(connSnap);
    expect(c1.state.phase).toBe(c2.state.phase);
    expect(c1.state.viewKey).toBe(c2.state.viewKey);

    // Desktop manual disconnect (webView === null)
    const manualSnap = makeSnapshot({
      identity: signedInIdentity,
      runtime: { status: 'disconnected', reason: 'manual-disconnect' },
      webView: null,
    });
    const m1 = tracker.handleScopeChange(
      { scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' },
      manualSnap,
    );
    const m2 = tracker.handleStateChange(manualSnap);
    expect(m1.state.phase).toBe('manual-disconnect');
    expect(m2.state.phase).toBe('manual-disconnect');
    expect(m1.state.viewKey).toBeNull();
    expect(m2.state.viewKey).toBeNull();

    // Desktop session-changed / non-retained disconnect (webView === null, runtime recovering)
    const desktopDroppedSnap = makeSnapshot({
      identity: signedInIdentity,
      runtime: { status: 'recovering' },
      webView: null,
    });
    const d1 = tracker.handleScopeChange(
      { scope: null, viewKey: null, retained: false, reason: 'session-changed' },
      desktopDroppedSnap,
    );
    const d2 = tracker.handleStateChange(desktopDroppedSnap);
    expect(d1.state.phase).toBe('disconnected');
    expect(d2.state.phase).toBe('disconnected');
    expect(d1.state.viewKey).toBeNull();
    expect(d2.state.viewKey).toBeNull();

    // Retained transient disconnect (webView !== null) preserves drafts (`cancelInFlight`)
    const retainedSnap = makeSnapshot({
      identity: signedInIdentity,
      runtime: { status: 'recovering' },
      webView: { viewKey: 'webview-9', scope: null },
    });
    const r1 = tracker.handleScopeChange(
      { scope: null, viewKey: 'webview-9', retained: true, reason: 'transient-disconnect' },
      retainedSnap,
    );
    const r2 = tracker.handleStateChange(retainedSnap);
    expect(r1.state.phase).toBe('transient-disconnect');
    expect(r2.state.phase).toBe('transient-disconnect');
    expect(r1.state.viewKey).toBe('webview-9');
    expect(r2.state.viewKey).toBe('webview-9');
    expect(r1.action).toBe('cancelInFlight');
    expect(r2.action).toBe('cancelInFlight');
  });

  it('binds cleanly to EventTarget shell events and unsubscribes on dispose', () => {
    const target = new EventTarget();
    let currentSnapshot = makeSnapshot();
    const shell = {
      get snapshot() {
        return currentSnapshot;
      },
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };

    const transitions: NimiShellLifecycleTransition[] = [];
    const unbind = bindNimiShellLifecycle(shell, {
      onTransition: (t) => transitions.push(t),
    });

    currentSnapshot = makeSnapshot({
      pendingRevocation: true,
      issue: { area: 'runtime', message: 'paused', reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' },
    });
    target.dispatchEvent(
      new CustomEvent('nimi:revoked', { detail: { reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' } }),
    );
    target.dispatchEvent(new CustomEvent('nimi:state-change', { detail: { snapshot: currentSnapshot } }));
    expect(transitions).toHaveLength(2);
    expect(transitions[1]?.state.revocationLatched).toBe(true);

    unbind();
    target.dispatchEvent(new CustomEvent('nimi:revoked', { detail: { reasonCode: 'SOURCE_NOT_ALLOWED' } }));
    expect(transitions).toHaveLength(2);
  });
});

describe('Copilot drawer ownership, pet switching, and read-only preview controller', () => {
  it('extracts route companionId accurately and ignores reserved top-level routes', () => {
    expect(extractRouteCompanionId('/pet-ein/health')).toBe('pet-ein');
    expect(extractRouteCompanionId('/pet-ein')).toBe('pet-ein');
    expect(extractRouteCompanionId('/care/pet-ein/sheet')).toBe('pet-ein');
    expect(extractRouteCompanionId('/setup')).toBeNull();
    expect(extractRouteCompanionId('/auth/login')).toBeNull();
    expect(extractRouteCompanionId('/admin/users')).toBeNull();
    expect(extractRouteCompanionId('/care/settings')).toBeNull();
    expect(extractRouteCompanionId('/')).toBeNull();
  });

  it('aborts in-flight stream and clears AI preview output on pet switch or account switch, while preserving prompt on retained transient disconnect', () => {
    const controller = createCopilotDrawerController();
    const aliceSnap = makePetSnapshot('user-alice', 'alice', [
      { id: 'pet-ein', name: 'Ein' },
      { id: 'pet-julia', name: 'Julia' },
    ]);

    // Select Ein from route pathname and start a preview generation
    controller.applySnapshot(aliceSnap, '/pet-ein/health');
    expect(controller.getState().selectedPetId).toBe('pet-ein');
    controller.setPrompt('Summarize Ein vaccines');
    const einRun = controller.beginRun(aliceSnap)!;
    expect(einRun).toBeTruthy();
    expect(controller.acceptDelta(einRun, 'Ein Rabies Booster preview')).toBe(true);
    expect(controller.getState().outputText).toBe('Ein Rabies Booster preview');

    // Switch pet to Julia mid-stream: aborts Ein's run, wipes Ein's output, drops late Ein deltas!
    const switched = controller.selectPet('pet-julia');
    expect(switched.changed).toBe(true);
    expect(switched.abortedRun).toBe(true);
    expect(controller.getState().outputText).toBe('');
    expect(controller.acceptDelta(einRun, 'Late Ein delta must be rejected')).toBe(false);
    expect(controller.completeRun(einRun, 'Late Ein completion must be rejected')).toBe(false);
    expect(controller.getState().outputText).toBe('');

    // Retained transient disconnect cancels in-flight run while preserving prompt draft
    const juliaRun = controller.beginRun(aliceSnap)!;
    expect(controller.acceptDelta(juliaRun, 'Partial Julia preview')).toBe(true);
    const transient = controller.applyShellLifecycleAction('cancelInFlight');
    expect(transient.abortedRun).toBe(true);
    expect(transient.clearedPrivateState).toBe(false);
    expect(controller.getState().prompt).toBe('Summarize Ein vaccines');

    // Switching EinVault account (Alice -> Bob) wipes Alice's prompt, output, and pet scope
    const bobSnap = makePetSnapshot('user-bob', 'bob', [{ id: 'pet-ein', name: 'Ein' }]);
    const accountSwitched = controller.applySnapshot(bobSnap, '/');
    expect(accountSwitched.accountChanged).toBe(true);
    expect(controller.getState().viewerUserId).toBe('user-bob');
    expect(controller.getState().prompt).toBe('');
    expect(controller.getState().outputText).toBe('');
    expect(controller.getState().selectedPetId).toBe('');

    // Revocation / sign-out clears private prompt and AI preview output
    controller.setPrompt('Bob draft prompt');
    const bobRun = controller.beginRun(bobSnap)!;
    controller.acceptDelta(bobRun, 'Bob preview');
    const cleared = controller.applyShellLifecycleAction('clearPrivateState');
    expect(cleared.clearedPrivateState).toBe(true);
    expect(controller.getState().prompt).toBe('');
    expect(controller.getState().outputText).toBe('');
  });

  it('fails closed on HTTP 401 snapshot response and refuses unauthenticated AI execution', async () => {
    const snap = await fetchLivePetSnapshot(async () =>
      Response.json({ error: 'Sign in required', authenticated: false, initialized: true }, { status: 401 }),
    );
    expect(snap.authenticated).toBe(false);
    expect(snap.initialized).toBe(true);
    expect(snap.pets).toHaveLength(0);

    const run = await runPetCareCopilotStream({
      prompt: 'Summarize',
      snapshot: snap,
      requireRuntimeFn: async () => {
        throw new Error('Must not call requireNimiRuntime when unauthenticated');
      },
    });
    expect(run.status).toBe('failed');
  });
});
