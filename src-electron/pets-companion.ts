import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall, NimiIntegrationProviderOperation } from '@nimiplatform/sdk/app';
import type {
  EinVaultPetsStore,
  ListPetsFilter,
  ListUpcomingCareFilter,
} from './pets-store.js';

export type PetsIntegrationClient = Pick<
  NimiElectronAppBusinessServices['integration'],
  'registerProvider' | 'pollProvider' | 'completeProvider' | 'unregisterProvider'
>;

export interface EinVaultPetsProviderBackend {
  checkLiveHealth(signal?: AbortSignal): Promise<{ readonly status: string }>;
  getPetsStore(): Pick<EinVaultPetsStore, 'listPets' | 'listUpcomingCare'>;
}

export const EINVAULT_PETS_INTEGRATION_ID = 'io.github.nimiplatform.einvault.pets.v1';
export const EINVAULT_PETS_DISPLAY_NAME = 'EinVault · Pet Health & Care';
export const EINVAULT_PETS_LIST_OP = 'pets.list';
export const EINVAULT_PETS_UPCOMING_CARE_OP = 'pets.upcoming_care';

const VALID_REMINDER_TYPES = new Set(['vet', 'medication', 'vaccination', 'grooming', 'other']);

const LIST_PETS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    species: { type: 'string', minLength: 1, maxLength: 40 },
    include_archived: { type: 'boolean' },
    search: { type: 'string', minLength: 1, maxLength: 120 },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const LIST_PETS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    as_of: { type: 'string' },
    initialized: { type: 'boolean' },
    total_count: { type: 'integer' },
    pets: {
      type: 'array',
      items: { type: 'object' },
    },
  },
  required: ['as_of', 'initialized', 'total_count', 'pets'],
});

const UPCOMING_CARE_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    pet_id: { type: 'string', minLength: 1, maxLength: 64 },
    type: { type: 'string', enum: ['vet', 'medication', 'vaccination', 'grooming', 'other'] },
    within_days: { type: 'integer', minimum: 1, maximum: 365 },
    include_overdue: { type: 'boolean' },
  },
});

const UPCOMING_CARE_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    as_of: { type: 'string' },
    initialized: { type: 'boolean' },
    within_days: { type: 'integer' },
    include_overdue: { type: 'boolean' },
    upcoming_reminders_count: { type: 'integer' },
    active_medications_count: { type: 'integer' },
    upcoming_reminders: {
      type: 'array',
      items: { type: 'object' },
    },
    active_medications: {
      type: 'array',
      items: { type: 'object' },
    },
  },
  required: [
    'as_of',
    'initialized',
    'within_days',
    'include_overdue',
    'upcoming_reminders_count',
    'active_medications_count',
    'upcoming_reminders',
    'active_medications',
  ],
});

export const EINVAULT_PETS_OPERATIONS: readonly NimiIntegrationProviderOperation[] = Object.freeze([
  {
    name: EINVAULT_PETS_LIST_OP,
    displayName: 'List tracked pets',
    description:
      'List companions stored in live local EinVault SQLite storage with species, breed, latest weight, active medication count, vaccination count, and open reminder count.',
    inputSchemaJson: LIST_PETS_INPUT_SCHEMA,
    outputSchemaJson: LIST_PETS_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
  {
    name: EINVAULT_PETS_UPCOMING_CARE_OP,
    displayName: 'List upcoming pet care & medications',
    description:
      'Read upcoming or overdue vaccinations, vet visits, medication reminders, grooming tasks, and active medication schedules directly from live local EinVault SQLite storage.',
    inputSchemaJson: UPCOMING_CARE_INPUT_SCHEMA,
    outputSchemaJson: UPCOMING_CARE_OUTPUT_SCHEMA,
    effect: 'read',
    supportsCancel: false,
    retryPolicy: 'none',
  },
]);

const OPERATION_NAMES = new Set<string>(EINVAULT_PETS_OPERATIONS.map((op) => op.name));

function parseJsonObjectInput(rawInputJson: string): Record<string, unknown> {
  const trimmed = rawInputJson.trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  return parsed as Record<string, unknown>;
}

function assertOnlyAllowedKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) {
      throw new Error('EINVAULT_INVALID_INPUT');
    }
  }
}

function readOptionalTrimmedString(
  input: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  return trimmed;
}

function readOptionalBoolean(input: Record<string, unknown>, key: string): boolean | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  return value;
}

function readOptionalInteger(
  input: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error('EINVAULT_INVALID_INPUT');
  }
  return value;
}

export class EinVaultPetsCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly integration: PetsIntegrationClient,
    private readonly backend: EinVaultPetsProviderBackend,
  ) {}

  getTargetRef(): string | undefined {
    return this.target;
  }

  async serve(): Promise<void> {
    const registration = await this.integration.registerProvider({
      integrationId: EINVAULT_PETS_INTEGRATION_ID,
      displayName: EINVAULT_PETS_DISPLAY_NAME,
      operations: [...EINVAULT_PETS_OPERATIONS],
      skill:
        'Read live companion profiles, weights, upcoming vaccination/vet/grooming reminders, and active medication schedules directly from the local EinVault SQLite database. All operations are strictly read-only.',
    });
    this.target = registration.targetRef;

    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25_000 });
        if (this.lifetime.signal.aborted) {
          break;
        }
        for (const canceledCallId of batch.canceledCallIds) {
          this.active.get(canceledCallId)?.abort();
        }
        for (const call of batch.calls) {
          void this.handleCall(call).catch(() => {
            // Invalidated sessions cannot deliver completions.
          });
        }
      }
    } finally {
      this.stop();
      if (this.target) {
        try {
          await this.integration.unregisterProvider({ targetRef: this.target });
        } catch {
          // Ignore unregister failure after session invalidation or shutdown.
        }
      }
    }
  }

  stop(): void {
    this.lifetime.abort();
    for (const controller of this.active.values()) {
      controller.abort();
    }
  }

  async executeOperation(
    operation: string,
    rawInputJson: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const input = parseJsonObjectInput(rawInputJson);
    signal.throwIfAborted();

    if (operation !== EINVAULT_PETS_LIST_OP && operation !== EINVAULT_PETS_UPCOMING_CARE_OP) {
      throw new Error('EINVAULT_UNSUPPORTED_OPERATION');
    }

    await this.backend.checkLiveHealth(signal);
    signal.throwIfAborted();
    const store = this.backend.getPetsStore();

    if (operation === EINVAULT_PETS_LIST_OP) {
      assertOnlyAllowedKeys(input, ['species', 'include_archived', 'search', 'limit']);
      const filter: ListPetsFilter = {
        species: readOptionalTrimmedString(input, 'species', 40),
        includeArchived: readOptionalBoolean(input, 'include_archived'),
        search: readOptionalTrimmedString(input, 'search', 120),
        limit: readOptionalInteger(input, 'limit', 1, 200),
      };

      const result = store.listPets(filter);
      return {
        as_of: result.asOf,
        initialized: result.initialized,
        total_count: result.totalCount,
        pets: result.pets.map((pet) => ({
          id: pet.id,
          name: pet.name,
          species: pet.species,
          breed: pet.breed,
          dob: pet.dob,
          sex: pet.sex,
          weight_unit: pet.weightUnit,
          is_active: pet.isActive,
          vet_name: pet.vetName,
          vet_clinic: pet.vetClinic,
          latest_weight: pet.latestWeight
            ? {
                weight: pet.latestWeight.weight,
                unit: pet.latestWeight.unit,
                recorded_at: pet.latestWeight.recordedAt,
              }
            : null,
          active_medication_count: pet.activeMedicationCount,
          open_reminder_count: pet.openReminderCount,
          vaccination_count: pet.vaccinationCount,
          recent_health_event_title: pet.recentHealthEventTitle,
          recent_health_event_at: pet.recentHealthEventAt,
        })),
      };
    }

    assertOnlyAllowedKeys(input, ['pet_id', 'type', 'within_days', 'include_overdue']);
    const petId = readOptionalTrimmedString(input, 'pet_id', 64);
    const type = readOptionalTrimmedString(input, 'type', 32)?.toLowerCase();
    if (type !== undefined && !VALID_REMINDER_TYPES.has(type)) {
      throw new Error('EINVAULT_INVALID_INPUT');
    }
    const withinDays = readOptionalInteger(input, 'within_days', 1, 365);
    const includeOverdue = readOptionalBoolean(input, 'include_overdue');

    const filter: ListUpcomingCareFilter = {
      petId,
      type,
      withinDays,
      includeOverdue,
    };

    const result = store.listUpcomingCare(filter);
    return {
      as_of: result.asOf,
      initialized: result.initialized,
      within_days: result.withinDays,
      include_overdue: result.includeOverdue,
      upcoming_reminders_count: result.upcomingReminders.length,
      active_medications_count: result.activeMedications.length,
      upcoming_reminders: result.upcomingReminders.map((rem) => ({
        id: rem.id,
        pet_id: rem.companionId,
        pet_name: rem.companionName,
        title: rem.title,
        description: rem.description,
        type: rem.type,
        due_at: rem.dueAt,
        is_overdue: rem.isOverdue,
        days_until_due: rem.daysUntilDue,
        is_recurring: rem.isRecurring,
        recurrence_unit: rem.recurrenceUnit,
        recurrence_interval: rem.recurrenceInterval,
        medication_id: rem.medicationId,
      })),
      active_medications: result.activeMedications.map((med) => ({
        id: med.id,
        pet_id: med.companionId,
        pet_name: med.companionName,
        name: med.name,
        dose: med.dose,
        instructions: med.instructions,
        started_on: med.startedOn,
        ended_on: med.endedOn,
        last_given_at: med.lastGivenAt,
        doses_logged: med.dosesLogged,
      })),
    };
  }

  private async dispatch(
    call: NimiIntegrationProviderCall,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (call.targetRef !== this.target) {
      throw new Error('EINVAULT_TARGET_MISMATCH');
    }
    if (!call.consumerRef || !OPERATION_NAMES.has(call.operation)) {
      throw new Error('EINVAULT_UNSUPPORTED_OPERATION');
    }
    return this.executeOperation(call.operation, call.inputJson, signal);
  }

  private async handleCall(call: NimiIntegrationProviderCall): Promise<void> {
    const controller = new AbortController();
    this.active.set(call.callId, controller);
    try {
      let resultJson = '';
      let errorCode = '';
      try {
        resultJson = JSON.stringify(await this.dispatch(call, controller.signal));
      } catch (error) {
        errorCode = error instanceof Error && /^EINVAULT_[A-Z0-9_]+$/u.test(error.message)
          ? error.message
          : 'EINVAULT_OPERATION_FAILED';
      }
      if (controller.signal.aborted || this.lifetime.signal.aborted) {
        return;
      }
      await this.integration.completeProvider({
        callId: call.callId,
        resultJson,
        errorCode,
      });
    } finally {
      this.active.delete(call.callId);
    }
  }
}
