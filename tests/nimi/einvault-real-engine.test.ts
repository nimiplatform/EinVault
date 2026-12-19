import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import {
  appendNimiAssetSchemeToCsp,
  EinVaultBackend,
  injectNimiOverlayIntoHtml,
} from '../../src-electron/backend.js';
import {
  EINVAULT_PETS_INTEGRATION_ID,
  EINVAULT_PETS_LIST_OP,
  EINVAULT_PETS_UPCOMING_CARE_OP,
  EinVaultPetsCompanion,
  type PetsIntegrationClient,
} from '../../src-electron/pets-companion.js';
import {
  buildPetCareCopilotMessages,
  runPetCareCopilotStream,
} from '../../src-nimi/pet-care-copilot.js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEST_RENDERER_ORIGIN = 'https://einvault.invalid';

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function extractSessionCookie(headers: Headers): string | null {
  const setCookies = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of setCookies) {
    const match = /^einvault_session=([^;]+)/.exec(raw.trim());
    if (match?.[1]) {
      return `einvault_session=${match[1]}`;
    }
  }
  return null;
}

describe('Real upstream EinVault SvelteKit + Drizzle + better-sqlite3 engine', () => {
  const tempDirs: string[] = [];
  const activeBackends: EinVaultBackend[] = [];

  afterEach(async () => {
    while (activeBackends.length > 0) {
      const b = activeBackends.pop();
      if (b) {
        await b.stopAndWait();
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  });

  it('runs Drizzle migrations, handles CSRF-checked form writes, persists across server restart, serves integration.provide, and exits with 0 orphan processes', async () => {
    const tempUserData = await mkdtemp(path.join(os.tmpdir(), 'nimi-einvault-test-'));
    tempDirs.push(tempUserData);

    // --- PHASE 1: Boot fresh EinVault SvelteKit + SQLite server ---
    const backend1 = new EinVaultBackend({
      appRoot,
      userDataDir: tempUserData,
      packaged: false,
      rendererOrigin: TEST_RENDERER_ORIGIN,
      injectNimiOverlay: true,
    });
    activeBackends.push(backend1);

    const ready1 = await backend1.waitForReady();
    const pid1 = backend1.getChildPid();
    expect(pid1).toBeTypeOf('number');
    expect(ready1.health.status).toBe('ok');
    expect(existsSync(ready1.dbPath)).toBe(true);
    expect(ready1.dbPath).toContain('einvault-data');

    // Fresh server serves real HTML UI on /setup (via / redirect or directly) with Nimi overlay injected
    const rootResp = await backend1.proxyRequest(
      '/',
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/`, { method: 'GET' }),
      TEST_RENDERER_ORIGIN,
    );
    expect([200, 302, 303]).toContain(rootResp.status);

    const setupPageResp = await backend1.proxyRequest(
      '/setup',
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/setup`, { method: 'GET' }),
      TEST_RENDERER_ORIGIN,
    );
    expect(setupPageResp.status).toBe(200);
    const setupHtml = await setupPageResp.text();
    expect(setupHtml).toContain('EinVault');
    expect(setupHtml).toContain('/_nimi/nimi-overlay.css');
    expect(setupHtml).toContain('/_nimi/nimi-overlay.js');

    // Verify CSP nonce matches our injected script tag
    const cspHeader = setupPageResp.headers.get('content-security-policy') ?? '';
    const nonceMatch = /'nonce-([^']+)'/i.exec(cspHeader);
    expect(nonceMatch?.[1]).toBeTruthy();
    expect(setupHtml).toContain(`nonce="${nonceMatch![1]}" src="/_nimi/nimi-overlay.js"`);

    // 1. Create real local admin account via SvelteKit POST /setup action (tests CSRF ORIGIN matching!)
    const setupForm = new URLSearchParams({
      displayName: 'Alice',
      username: 'alice',
      password: 'Password123!',
      confirmPassword: 'Password123!',
    });
    const setupPostResp = await backend1.proxyRequest(
      '/setup',
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/setup`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'text/html',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: setupForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
    );
    expect([302, 303], `POST /setup returned ${setupPostResp.status}: ${await setupPostResp.clone().text()}`).toContain(setupPostResp.status);
    const sessionCookie = extractSessionCookie(setupPostResp.headers);
    expect(sessionCookie).toBeTruthy();

    // 2. Create a real companion via SvelteKit POST /companions/new action
    const petForm = new URLSearchParams({
      name: 'Ein',
      species: 'dog',
      breed: 'Pembroke Welsh Corgi',
      sex: 'male',
      dob: '2022-03-15',
      weightUnit: 'lbs',
      bio: 'Data dog who loves kibble and checkups.',
    });
    const createPetResp = await backend1.proxyRequest(
      '/companions/new',
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/companions/new`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'text/html',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: petForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect([302, 303], `POST /companions/new returned ${createPetResp.status}: ${await createPetResp.clone().text()}`).toContain(createPetResp.status);
    const petLocation = createPetResp.headers.get('location') ?? '';
    const petIdMatch = /\/([A-Za-z0-9_-]+)$/.exec(petLocation);
    expect(petIdMatch?.[1]).toBeTruthy();
    const petId = petIdMatch![1];

    // 3. Log a real vaccination health event via SvelteKit POST /<petId>/health?/addHealth
    const vaccineForm = new URLSearchParams({
      type: 'vaccination',
      title: 'Rabies 3-Year Booster',
      occurredAt: '2026-04-10',
      vetName: 'Dr. Bacchus',
      vetClinic: 'Animal Treasure Veterinary',
      notes: 'Tolerated well, no side effects.',
    });
    const addHealthResp = await backend1.proxyRequest(
      `/${petId}/health`,
      '?/addHealth',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}/health?/addHealth`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: vaccineForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(addHealthResp.status).toBe(200);
    const addHealthBody = await addHealthResp.text();
    expect(addHealthBody).toContain('success');

    // 4. Log a real weight entry via SvelteKit POST /<petId>/health?/addWeight
    const weightForm = new URLSearchParams({
      weight: '28.4',
      unit: 'lbs',
      recordedAt: '2026-04-12',
      notes: 'Healthy spring weigh-in',
    });
    const addWeightResp = await backend1.proxyRequest(
      `/${petId}/health`,
      '?/addWeight',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}/health?/addWeight`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: weightForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(addWeightResp.status).toBe(200);

    // 5. Add a real active medication via SvelteKit POST /<petId>/medications?/create
    const medForm = new URLSearchParams({
      name: 'Heartgard Plus',
      dose: '1 chewable',
      instructions: 'Give with evening meal on the 1st of each month',
      startedOn: '2026-01-01',
    });
    const addMedResp = await backend1.proxyRequest(
      `/${petId}/medications`,
      '?/create',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}/medications?/create`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: medForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(addMedResp.status).toBe(200);

    // 6. Add an upcoming reminder via SvelteKit POST /<petId>/reminders?/add
    const futureDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    const remForm = new URLSearchParams({
      title: 'Annual DHPP Booster',
      description: 'Schedule morning slot with Dr. Bacchus',
      type: 'vaccination',
      dueAt: futureDue,
    });
    const addRemResp = await backend1.proxyRequest(
      `/${petId}/reminders`,
      '?/add',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}/reminders?/add`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
          origin: TEST_RENDERER_ORIGIN,
        },
        body: remForm.toString(),
      }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(addRemResp.status).toBe(200);

    // Confirm live SQLite snapshot sees everything before shutdown
    const snap1 = backend1.getPetsStore().getLiveSnapshot();
    expect(snap1.initialized).toBe(true);
    expect(snap1.activePetCount).toBe(1);
    expect(snap1.pets[0]?.name).toBe('Ein');
    expect(snap1.pets[0]?.latestWeight?.weight).toBe(28.4);
    expect(snap1.healthEvents.some((e) => e.title === 'Rabies 3-Year Booster')).toBe(true);
    expect(snap1.medications.some((m) => m.name === 'Heartgard Plus' && m.isActive)).toBe(true);
    expect(snap1.reminders.some((r) => r.title === 'Annual DHPP Booster')).toBe(true);

    // --- PHASE 2: Stop server #1 and confirm PID exited cleanly ---
    await backend1.stopAndWait();
    expect(isPidAlive(pid1!)).toBe(false);

    // --- PHASE 3: Restart brand-new EinVault server against SAME temp SQLite DB ---
    const backend2 = new EinVaultBackend({
      appRoot,
      userDataDir: tempUserData,
      packaged: false,
      rendererOrigin: TEST_RENDERER_ORIGIN,
      injectNimiOverlay: true,
    });
    activeBackends.push(backend2);

    const ready2 = await backend2.waitForReady();
    const pid2 = backend2.getChildPid();
    expect(pid2).toBeTypeOf('number');
    expect(pid2).not.toBe(pid1);
    expect(ready2.health.status).toBe('ok');

    // Persisted session cookie authenticates immediately; with 1 pet, EinVault redirects "/" -> "/<petId>"
    const rootAfterRestart = await backend2.proxyRequest(
      '/',
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/`, { method: 'GET' }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(rootAfterRestart.status).toBe(302);
    expect(rootAfterRestart.headers.get('location')).toBe(`/${petId}`);

    const petPageResp = await backend2.proxyRequest(
      `/${petId}`,
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}`, { method: 'GET' }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(petPageResp.status).toBe(200);
    const petHtml = await petPageResp.text();
    expect(petHtml).toContain('Ein');
    expect(petHtml).toContain('/_nimi/nimi-overlay.js');

    // Health page HTML still contains persisted vaccination & weight from disk
    const healthResp = await backend2.proxyRequest(
      `/${petId}/health`,
      '',
      new Request(`${TEST_RENDERER_ORIGIN}/${petId}/health`, { method: 'GET' }),
      TEST_RENDERER_ORIGIN,
      sessionCookie!,
    );
    expect(healthResp.status).toBe(200);
    const healthHtml = await healthResp.text();
    expect(healthHtml).toContain('Rabies 3-Year Booster');
    expect(healthHtml).toContain('28.4');

    // --- PHASE 4: Exercise integration.provide (io.github.nimiplatform.einvault.pets.v1) ---
    const completions: Array<{ callId: string; resultJson: string; errorCode: string }> = [];
    const targetRef = 'target:einvault-live';
    const queuedCalls: NimiIntegrationProviderCall[] = [
      {
        callId: 'call-list-all',
        targetRef,
        consumerRef: 'consumer:home',
        operation: EINVAULT_PETS_LIST_OP,
        inputJson: JSON.stringify({ species: 'dog', search: 'Ein', limit: 10 }),
      },
      {
        callId: 'call-upcoming',
        targetRef,
        consumerRef: 'consumer:home',
        operation: EINVAULT_PETS_UPCOMING_CARE_OP,
        inputJson: JSON.stringify({ pet_id: petId, within_days: 30, include_overdue: true }),
      },
      {
        callId: 'call-bad-key',
        targetRef,
        consumerRef: 'consumer:home',
        operation: EINVAULT_PETS_LIST_OP,
        inputJson: JSON.stringify({ unexpected: true }),
      },
      {
        callId: 'call-bad-type',
        targetRef,
        consumerRef: 'consumer:home',
        operation: EINVAULT_PETS_UPCOMING_CARE_OP,
        inputJson: JSON.stringify({ type: 'invalid-category' }),
      },
      {
        callId: 'call-bad-op',
        targetRef,
        consumerRef: 'consumer:home',
        operation: 'pets.delete_all',
        inputJson: '{}',
      },
      {
        callId: 'call-wrong-target',
        targetRef: 'target:other-app',
        consumerRef: 'consumer:home',
        operation: EINVAULT_PETS_LIST_OP,
        inputJson: '{}',
      },
    ];

    let registeredId = '';
    let pollCount = 0;
    const mockIntegration: PetsIntegrationClient = {
      async registerProvider(input) {
        registeredId = input.integrationId;
        return { targetRef };
      },
      async pollProvider() {
        pollCount += 1;
        if (pollCount === 1) {
          return { calls: queuedCalls, canceledCallIds: [] };
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { calls: [], canceledCallIds: [] };
      },
      async completeProvider(input) {
        completions.push(input);
        if (completions.length >= queuedCalls.length) {
          companion.stop();
        }
      },
      async unregisterProvider() {},
    };

    const companion = new EinVaultPetsCompanion(mockIntegration, backend2);
    await companion.serve();

    expect(registeredId).toBe(EINVAULT_PETS_INTEGRATION_ID);
    expect(completions).toHaveLength(queuedCalls.length);

    const byId = new Map(completions.map((c) => [c.callId, c]));

    // Valid pets.list
    const listRes = byId.get('call-list-all')!;
    expect(listRes.errorCode).toBe('');
    const listPayload = JSON.parse(listRes.resultJson) as {
      initialized: boolean;
      total_count: number;
      pets: Array<{
        id: string;
        name: string;
        latest_weight: { weight: number; unit: string } | null;
        active_medication_count: number;
        open_reminder_count: number;
        vaccination_count: number;
      }>;
    };
    expect(listPayload.initialized).toBe(true);
    expect(listPayload.total_count).toBe(1);
    expect(listPayload.pets[0]?.id).toBe(petId);
    expect(listPayload.pets[0]?.name).toBe('Ein');
    expect(listPayload.pets[0]?.latest_weight?.weight).toBe(28.4);
    expect(listPayload.pets[0]?.active_medication_count).toBe(1);
    expect(listPayload.pets[0]?.open_reminder_count).toBe(1);
    expect(listPayload.pets[0]?.vaccination_count).toBe(1);

    // Valid pets.upcoming_care
    const upcomingRes = byId.get('call-upcoming')!;
    expect(upcomingRes.errorCode).toBe('');
    const upcomingPayload = JSON.parse(upcomingRes.resultJson) as {
      upcoming_reminders_count: number;
      active_medications_count: number;
      upcoming_reminders: Array<{ title: string; type: string }>;
      active_medications: Array<{ name: string }>;
    };
    expect(upcomingPayload.upcoming_reminders_count).toBe(1);
    expect(upcomingPayload.upcoming_reminders[0]?.title).toBe('Annual DHPP Booster');
    expect(upcomingPayload.active_medications_count).toBe(1);
    expect(upcomingPayload.active_medications[0]?.name).toBe('Heartgard Plus');

    // Fail-closed checks
    expect(byId.get('call-bad-key')?.errorCode).toBe('EINVAULT_INVALID_INPUT');
    expect(byId.get('call-bad-type')?.errorCode).toBe('EINVAULT_INVALID_INPUT');
    expect(byId.get('call-bad-op')?.errorCode).toBe('EINVAULT_UNSUPPORTED_OPERATION');
    expect(byId.get('call-wrong-target')?.errorCode).toBe('EINVAULT_TARGET_MISMATCH');

    // Also test direct malformed JSON & out-of-range fail-closed validation
    await expect(
      companion.executeOperation(EINVAULT_PETS_LIST_OP, '{bad json', new AbortController().signal),
    ).rejects.toThrow('EINVAULT_INVALID_INPUT');
    await expect(
      companion.executeOperation(
        EINVAULT_PETS_UPCOMING_CARE_OP,
        JSON.stringify({ within_days: 999 }),
        new AbortController().signal,
      ),
    ).rejects.toThrow('EINVAULT_INVALID_INPUT');

    // --- PHASE 5: Stop restarted server and verify PID exited cleanly (0 orphan node.exe) ---
    await backend2.stopAndWait();
    expect(isPidAlive(pid2!)).toBe(false);
  });
});

describe('Pet Care Copilot & overlay injection helpers', () => {
  it('injects overlay tags with matching CSP nonce idempotently and adds nimi-app-asset scheme', () => {
    const html = '<!doctype html><html><head><title>EinVault</title></head><body><div>App</div></body></html>';
    const injected = injectNimiOverlayIntoHtml(html, 'abc123XYZ');
    expect(injected).toContain('<link rel="stylesheet" href="/_nimi/nimi-overlay.css">');
    expect(injected).toContain('<script type="module" nonce="abc123XYZ" src="/_nimi/nimi-overlay.js"></script>');
    expect(injectNimiOverlayIntoHtml(injected, 'abc123XYZ')).toBe(injected);

    const csp = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:";
    const updated = appendNimiAssetSchemeToCsp(csp);
    expect(updated).toContain("img-src 'self' data: blob: nimi-app-asset:");
    expect(updated).toContain("media-src 'self' blob: nimi-app-asset:");
  });

  it('builds grounded copilot prompts with non-veterinary disclaimer and streams via Nimi runtime', async () => {
    const snapshot = {
      asOf: '2026-04-15T12:00:00.000Z',
      initialized: true,
      userCount: 1,
      petCount: 2,
      activePetCount: 2,
      pets: [
        {
          id: 'pet-ein',
          name: 'Ein',
          species: 'dog',
          breed: 'Corgi',
          dob: '2022-03-15',
          dobApproximate: false,
          homecomingDate: null,
          sex: 'male',
          weightUnit: 'lbs',
          microchip: null,
          bio: null,
          feedingSchedule: 'Half cup AM/PM',
          walkSchedule: '2 walks daily',
          medicationSchedule: null,
          vetName: 'Dr. Bacchus',
          vetPhone: '555-0100',
          vetClinic: 'Animal Treasure',
          emergencyContactName: null,
          emergencyContactPhone: null,
          isActive: true,
          archivedAt: null,
          latestWeight: { weight: 28.4, unit: 'lbs', recordedAt: '2026-04-12T00:00:00.000Z' },
          activeMedicationCount: 1,
          openReminderCount: 1,
          vaccinationCount: 1,
          recentHealthEventTitle: 'Rabies Booster',
          recentHealthEventAt: '2026-04-10T00:00:00.000Z',
        },
        {
          id: 'pet-julia',
          name: 'Julia',
          species: 'cat',
          breed: 'Russian Blue',
          dob: '2021-11-20',
          dobApproximate: false,
          homecomingDate: null,
          sex: 'female',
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
        },
      ],
      healthEvents: [
        {
          id: 'ev-1',
          companionId: 'pet-ein',
          companionName: 'Ein',
          type: 'vaccination',
          title: 'Rabies Booster',
          notes: '3-year dose',
          occurredAt: '2026-04-10T00:00:00.000Z',
          vetName: 'Dr. Bacchus',
          vetClinic: 'Animal Treasure',
          severity: null,
          resolvedAt: null,
        },
      ],
      medications: [],
      weights: [],
      reminders: [],
      dailyLogs: [],
      journalEntries: [],
      notes: [],
    };

    const messages = buildPetCareCopilotMessages({
      prompt: 'Prepare vet visit notes for Ein.',
      snapshot,
      selectedPetId: 'pet-ein',
    });
    expect(messages[0]?.text).toContain('Ein (dog, Corgi)');
    expect(messages[0]?.text).toContain('Rabies Booster');
    expect(messages[0]?.text).not.toContain('Julia (cat');
    expect(messages[0]?.text).toContain('NOT constitute veterinary diagnosis');

    const deltas: string[] = [];
    const result = await runPetCareCopilotStream({
      prompt: 'Vet visit prep',
      snapshot,
      selectedPetId: 'pet-ein',
      onDelta: (text) => deltas.push(text),
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: {
              ai: {
                text: {
                  streamTurn: async () => ({
                    cancel: async () => {},
                    async *[Symbol.asyncIterator]() {
                      yield { type: 'delta', text: 'Vet prep: ' };
                      yield { type: 'delta', text: 'Ein received Rabies Booster on 2026-04-10.' };
                      yield { type: 'completed' };
                    },
                  }),
                },
              },
            },
          },
        }) as never,
    });

    expect(result.status).toBe('completed');
    if (result.status === 'completed') {
      expect(result.text).toBe('Vet prep: Ein received Rabies Booster on 2026-04-10.');
    }
    expect(deltas).toHaveLength(2);
  });
});
