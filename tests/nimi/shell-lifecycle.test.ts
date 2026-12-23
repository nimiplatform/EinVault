import { describe, expect, it } from 'vitest';
import type { NimiAppScope, NimiAppSessionSnapshot } from '@nimiplatform/app-shell';
import {
  bindNimiShellLifecycle,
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
    webView: null,
    pendingRevocation: false,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    revoked: false,
    view: null,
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

describe('EinVault session lifecycle', () => {
  it('reads already-connected and already-revoked sessions without waiting for another event', () => {
    const scope = makeScope('connection-a');
    const initial = makeSnapshot({
      identity: { status: 'signed-in', user: null, signal: new AbortController().signal, viewKey: 'identity-a' },
      runtime: { status: 'connected', scope }, view: { viewKey: scope.viewKey, scope },
    });
    for (const snapshot of [initial, makeSnapshot({ revoked: true })]) {
      const target = Object.assign(new EventTarget(), { snapshot });
      const changes: NimiShellLifecycleTransition[] = [];
      const dispose = bindNimiShellLifecycle(target, { onTransition: change => changes.push(change) });
      expect(changes[0].state.viewKey).toBe(snapshot.revoked ? null : 'connection-a');
      expect(changes[0].action).toBe(snapshot.revoked ? 'clearPrivateState' : 'keep');
      dispose();
      target.snapshot = makeSnapshot();
      target.dispatchEvent(new Event('nimi:state-change'));
      expect(changes).toHaveLength(1);
    }
  });

  it('cancels an interrupted preview, retains the local draft, then clears it on revocation', () => {
    const pets = makePetSnapshot('alice', 'alice', [{ id: 'pet-ein', name: 'Ein' }]);
    const drawer = createCopilotDrawerController();
    drawer.applySnapshot(pets, '/pet-ein/health');
    const scope = makeScope('connection-1');
    const target = Object.assign(new EventTarget(), { snapshot: makeSnapshot({
      identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
      runtime: { status: 'connected', scope }, view: { viewKey: 'web-1', scope },
    }) });
    const dispose = bindNimiShellLifecycle(target, {
      onTransition: ({ action }) => { drawer.applyShellLifecycleAction(action); },
    });
    drawer.setPrompt('Summarize vaccines');
    const run = drawer.beginRun(pets)!;
    expect(drawer.acceptDelta(run, 'Partial result')).toBe(true);
    target.snapshot = { ...target.snapshot, runtime: { status: 'recovering' }, view: { viewKey: 'web-1', scope: null } };
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(drawer.completeRun(run, 'Late result')).toBe(false);
    expect(drawer.getState().prompt).toBe('Summarize vaccines');
    target.snapshot = makeSnapshot({ revoked: true, issue: null });
    target.dispatchEvent(new Event('nimi:state-change'));
    expect(drawer.getState().prompt).toBe('');
    expect(drawer.getState().outputText).toBe('');
    dispose();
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
    expect(controller.getState().selectedPetId).toBeNull();
    expect(controller.beginRun(bobSnap)).toBeNull();

    // Revocation / sign-out clears private prompt and AI preview output
    controller.selectPet('');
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
