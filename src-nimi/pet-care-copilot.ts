import {
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeBlockedResult,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
} from '@nimiplatform/app-shell';
import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk';

export const ASSISTANT_SLOT_ID = 'assistant';

export interface PetWeightEntryView {
  readonly id: string;
  readonly companionId: string;
  readonly weight: number;
  readonly unit: string;
  readonly recordedAt: string;
  readonly notes: string | null;
}

export interface PetHealthEventView {
  readonly id: string;
  readonly companionId: string;
  readonly companionName: string;
  readonly type: string;
  readonly title: string;
  readonly notes: string | null;
  readonly occurredAt: string;
  readonly vetName: string | null;
  readonly vetClinic: string | null;
  readonly severity: string | null;
  readonly resolvedAt: string | null;
}

export interface PetMedicationView {
  readonly id: string;
  readonly companionId: string;
  readonly companionName: string;
  readonly name: string;
  readonly dose: string | null;
  readonly instructions: string | null;
  readonly startedOn: string;
  readonly endedOn: string | null;
  readonly isActive: boolean;
  readonly lastGivenAt: string | null;
  readonly dosesLogged: number;
}

export interface PetReminderView {
  readonly id: string;
  readonly companionId: string;
  readonly companionName: string;
  readonly title: string;
  readonly description: string | null;
  readonly type: string;
  readonly dueAt: string;
  readonly isRecurring: boolean;
  readonly recurrenceUnit: string | null;
  readonly recurrenceInterval: number | null;
  readonly medicationId: string | null;
  readonly completedAt: string | null;
  readonly isOverdue: boolean;
  readonly daysUntilDue: number;
}

export interface PetDailyLogView {
  readonly id: string;
  readonly companionId: string;
  readonly companionName: string;
  readonly type: string;
  readonly notes: string | null;
  readonly durationMinutes: number | null;
  readonly loggedAt: string;
}

export interface PetJournalEntryView {
  readonly companionId: string;
  readonly companionName: string;
  readonly date: string;
  readonly mood: string | null;
  readonly body: string;
}

export interface PetNoteView {
  readonly id: string;
  readonly companionId: string;
  readonly companionName: string;
  readonly title: string;
  readonly body: string;
  readonly sharedWithCaretakers: boolean;
  readonly pinned: boolean;
}

export interface PetProfileView {
  readonly id: string;
  readonly name: string;
  readonly species: string;
  readonly breed: string | null;
  readonly dob: string | null;
  readonly dobApproximate: boolean;
  readonly homecomingDate: string | null;
  readonly sex: string | null;
  readonly weightUnit: string;
  readonly microchip: string | null;
  readonly bio: string | null;
  readonly feedingSchedule: string | null;
  readonly walkSchedule: string | null;
  readonly medicationSchedule: string | null;
  readonly vetName: string | null;
  readonly vetPhone: string | null;
  readonly vetClinic: string | null;
  readonly emergencyContactName: string | null;
  readonly emergencyContactPhone: string | null;
  readonly isActive: boolean;
  readonly archivedAt: string | null;
  readonly latestWeight: {
    readonly weight: number;
    readonly unit: string;
    readonly recordedAt: string;
  } | null;
  readonly activeMedicationCount: number;
  readonly openReminderCount: number;
  readonly vaccinationCount: number;
  readonly recentHealthEventTitle: string | null;
  readonly recentHealthEventAt: string | null;
}

export interface EinVaultViewerSummary {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly role: 'admin' | 'member' | 'caretaker';
}

export interface EinVaultLiveSnapshot {
  readonly asOf: string;
  readonly initialized: boolean;
  readonly authenticated: boolean;
  readonly viewer: EinVaultViewerSummary | null;
  readonly userCount: number;
  readonly petCount: number;
  readonly activePetCount: number;
  readonly pets: readonly PetProfileView[];
  readonly healthEvents: readonly PetHealthEventView[];
  readonly medications: readonly PetMedicationView[];
  readonly weights: readonly PetWeightEntryView[];
  readonly reminders: readonly PetReminderView[];
  readonly dailyLogs: readonly PetDailyLogView[];
  readonly journalEntries: readonly PetJournalEntryView[];
  readonly notes: readonly PetNoteView[];
}

export type PetCareCopilotRunResult =
  | {
      readonly status: 'completed';
      readonly text: string;
    }
  | {
      readonly status: 'canceled';
      readonly text: string;
    }
  | {
      readonly status: 'connection-required';
      readonly blocked: NimiRequireRuntimeBlockedResult;
    }
  | {
      readonly status: 'failed';
      readonly message: string;
      readonly text: string;
    };

export async function fetchLivePetSnapshot(
  fetchImpl: typeof fetch = fetch,
): Promise<EinVaultLiveSnapshot> {
  const resp = await fetchImpl('/_nimi/api/pets/snapshot', {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });
  if (resp.status === 401) {
    const body = (await resp.json().catch(() => ({}))) as { initialized?: boolean };
    return {
      asOf: new Date().toISOString(),
      initialized: Boolean(body.initialized),
      authenticated: false,
      viewer: null,
      userCount: 0,
      petCount: 0,
      activePetCount: 0,
      pets: [],
      healthEvents: [],
      medications: [],
      weights: [],
      reminders: [],
      dailyLogs: [],
      journalEntries: [],
      notes: [],
    };
  }
  if (!resp.ok) {
    const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || `Failed to read live EinVault SQLite database (HTTP ${resp.status}).`,
    );
  }
  return (await resp.json()) as EinVaultLiveSnapshot;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return 'unknown date';
  return iso.slice(0, 10);
}

export function buildPetCareCopilotMessages(options: {
  readonly prompt: string;
  readonly snapshot: EinVaultLiveSnapshot;
  readonly selectedPetId?: string;
}): NimiLocalAppTextMessage[] {
  const { snapshot, selectedPetId } = options;
  const scopedPets = selectedPetId
    ? snapshot.pets.filter((p) => p.id === selectedPetId)
    : snapshot.pets.filter((p) => p.isActive);
  const scopedIds = new Set(scopedPets.map((p) => p.id));

  const petLines = scopedPets.map((pet) => {
    const parts = [
      `${pet.name} (${pet.species}${pet.breed ? `, ${pet.breed}` : ''})`,
      pet.sex ? `sex: ${pet.sex}` : null,
      pet.dob ? `DOB: ${pet.dob}${pet.dobApproximate ? ' (approx)' : ''}` : null,
      pet.latestWeight
        ? `latest weight: ${pet.latestWeight.weight} ${pet.latestWeight.unit} on ${fmtDate(pet.latestWeight.recordedAt)}`
        : null,
      pet.vetName || pet.vetClinic
        ? `vet: ${[pet.vetName, pet.vetClinic, pet.vetPhone].filter(Boolean).join(' · ')}`
        : null,
      pet.feedingSchedule ? `feeding: ${pet.feedingSchedule}` : null,
      pet.walkSchedule ? `activity: ${pet.walkSchedule}` : null,
      pet.medicationSchedule ? `med notes: ${pet.medicationSchedule}` : null,
      pet.emergencyContactName
        ? `emergency contact: ${pet.emergencyContactName}${pet.emergencyContactPhone ? ` (${pet.emergencyContactPhone})` : ''}`
        : null,
    ].filter(Boolean);
    return `- ${parts.join(' | ')}`;
  });

  const events = snapshot.healthEvents
    .filter((e) => scopedIds.has(e.companionId))
    .slice(0, 25)
    .map((e) => {
      const extra = [
        e.severity ? `severity: ${e.severity}` : null,
        e.resolvedAt ? `resolved: ${fmtDate(e.resolvedAt)}` : null,
        e.vetClinic || e.vetName ? [e.vetName, e.vetClinic].filter(Boolean).join(' @ ') : null,
        e.notes ? `notes: ${e.notes}` : null,
      ].filter(Boolean);
      return `- [${fmtDate(e.occurredAt)}] ${e.companionName} · ${e.type}: ${e.title}${extra.length ? ` (${extra.join('; ')})` : ''}`;
    });

  const meds = snapshot.medications
    .filter((m) => scopedIds.has(m.companionId))
    .slice(0, 25)
    .map((m) => {
      const status = m.isActive ? 'ACTIVE' : `ended ${m.endedOn ?? ''}`;
      const detail = [
        m.dose ? `dose: ${m.dose}` : null,
        m.instructions ? `instructions: ${m.instructions}` : null,
        `started: ${m.startedOn}`,
        m.lastGivenAt ? `last given: ${fmtDate(m.lastGivenAt)} (${m.dosesLogged} logged)` : `${m.dosesLogged} doses logged`,
      ].filter(Boolean);
      return `- [${status}] ${m.companionName} · ${m.name} (${detail.join('; ')})`;
    });

  const reminders = snapshot.reminders
    .filter((r) => scopedIds.has(r.companionId))
    .slice(0, 25)
    .map((r) => {
      const status = r.isOverdue
        ? `OVERDUE by ${Math.abs(r.daysUntilDue)}d`
        : `due in ${r.daysUntilDue}d`;
      const recur = r.isRecurring && r.recurrenceUnit
        ? `, every ${r.recurrenceInterval ?? 1} ${r.recurrenceUnit}(s)`
        : '';
      return `- [${fmtDate(r.dueAt)} · ${status}] ${r.companionName} · ${r.type}: ${r.title}${recur}${r.description ? ` — ${r.description}` : ''}`;
    });

  const weights = snapshot.weights
    .filter((w) => scopedIds.has(w.companionId))
    .slice(0, 20)
    .map((w) => {
      const petName = scopedPets.find((p) => p.id === w.companionId)?.name ?? w.companionId;
      return `- [${fmtDate(w.recordedAt)}] ${petName}: ${w.weight} ${w.unit}${w.notes ? ` (${w.notes})` : ''}`;
    });

  const logs = snapshot.dailyLogs
    .filter((l) => scopedIds.has(l.companionId))
    .slice(0, 20)
    .map((l) => {
      const dur = l.durationMinutes ? ` (${l.durationMinutes} min)` : '';
      return `- [${fmtDate(l.loggedAt)}] ${l.companionName} · ${l.type}${dur}${l.notes ? `: ${l.notes}` : ''}`;
    });

  const journals = snapshot.journalEntries
    .filter((j) => scopedIds.has(j.companionId))
    .slice(0, 12)
    .map((j) => `- [${j.date}] ${j.companionName}${j.mood ? ` (mood: ${j.mood})` : ''}: ${j.body || '(no text)'}`);

  const notes = snapshot.notes
    .filter((n) => scopedIds.has(n.companionId))
    .slice(0, 10)
    .map((n) => `- ${n.companionName} · ${n.title}${n.sharedWithCaretakers ? ' [sitter-shared]' : ''}: ${n.body}`);

  const systemText = [
    'You are the EinVault Pet Care Copilot.',
    `Snapshot timestamp: ${snapshot.asOf}.`,
    'You summarize, organize, and help prepare care checklists strictly from the user\'s live local EinVault SQLite pet records below.',
    'STRICT SAFETY, OWNERSHIP & ACCURACY RULES:',
    '1. Ground every fact strictly in the records provided below. Never invent vaccinations, diagnoses, medications, dosages, or dates.',
    '2. Clearly note that this summary is informational only and does NOT constitute veterinary diagnosis, prescription, or medical advice. Direct clinical questions or urgent symptoms to a licensed veterinarian.',
    '3. Flag overdue reminders or missing records clearly so the caregiver can review them with their vet.',
    '4. Your output is a read-only preview draft only — never claim that a care record has been saved or modified in EinVault.',
    '',
    'Tracked Companions:',
    petLines.length > 0 ? petLines.join('\n') : '- (No pets recorded yet in EinVault)',
    '',
    'Health Events (Vaccinations, Vet Visits, Procedures, Incidents):',
    events.length > 0 ? events.join('\n') : '- (none recorded)',
    '',
    'Medications:',
    meds.length > 0 ? meds.join('\n') : '- (none recorded)',
    '',
    'Open Reminders (Upcoming & Overdue):',
    reminders.length > 0 ? reminders.join('\n') : '- (none open)',
    '',
    'Recent Weight History:',
    weights.length > 0 ? weights.join('\n') : '- (none recorded)',
    '',
    'Recent Daily Care Logs:',
    logs.length > 0 ? logs.join('\n') : '- (none recorded)',
    '',
    'Recent Journal & Mood Notes:',
    journals.length > 0 ? journals.join('\n') : '- (none recorded)',
    '',
    'Companion & Sitter Notes:',
    notes.length > 0 ? notes.join('\n') : '- (none recorded)',
  ].join('\n');

  const defaultPrompt =
    'Summarize my pets\' health timeline, highlight upcoming or overdue vaccinations and medication schedules, and list practical questions for our next vet visit.';

  return [
    { role: 'system', text: systemText },
    { role: 'user', text: options.prompt.trim() || defaultPrompt },
  ];
}

export async function runPetCareCopilotStream(options: {
  readonly prompt: string;
  readonly snapshot: EinVaultLiveSnapshot;
  readonly selectedPetId?: string;
  readonly onDelta?: (accumulatedText: string) => void;
  readonly signal?: AbortSignal;
  readonly requireRuntimeFn?: (
    options?: NimiRequireRuntimeOptions,
  ) => Promise<NimiRequireRuntimeResult>;
}): Promise<PetCareCopilotRunResult> {
  if (!options.snapshot.authenticated) {
    return {
      status: 'failed',
      message: 'Sign in to EinVault before generating a Pet Care Copilot summary.',
      text: '',
    };
  }
  if (
    options.selectedPetId &&
    !options.snapshot.pets.some((pet) => pet.id === options.selectedPetId)
  ) {
    return {
      status: 'failed',
      message: 'Selected pet is not available in the active EinVault account scope.',
      text: '',
    };
  }

  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  const runtimeResult = await requireFn({
    feature: 'Pet Care Copilot',
    action: 'ai',
    slotId: ASSISTANT_SLOT_ID,
    signal: options.signal,
  });

  if (isNimiConnectionRequiredResult(runtimeResult)) {
    return { status: 'connection-required', blocked: runtimeResult };
  }
  if (!runtimeResult.ok) {
    return { status: 'failed', message: 'Nimi Runtime is currently unavailable.', text: '' };
  }

  const { scope } = runtimeResult;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  const messages = buildPetCareCopilotMessages({
    prompt: options.prompt,
    snapshot: options.snapshot,
    selectedPetId: options.selectedPetId,
  });

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: ASSISTANT_SLOT_ID },
    messages,
    temperature: 0.3,
    maxTokens: 1600,
  });

  let accumulated = '';
  let canceled = false;

  const cancelStream = (): void => {
    if (canceled) return;
    canceled = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream) {
      if (canceled || options.signal?.aborted || scope.signal.aborted) {
        cancelStream();
        return { status: 'canceled', text: accumulated };
      }
      if (event.type === 'delta') {
        accumulated += event.text;
        options.onDelta?.(accumulated);
      } else if (event.type === 'failed') {
        return {
          status: 'failed',
          message: event.actionHint || event.reasonCode || 'Pet Care Copilot request failed.',
          text: accumulated,
        };
      } else if (event.type === 'completed') {
        break;
      }
    }
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return { status: 'completed', text: accumulated };
  } catch (error) {
    if (canceled || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: accumulated };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : 'Pet Care Copilot request failed.',
      text: accumulated,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}
