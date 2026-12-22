import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export const EINVAULT_SESSION_COOKIE_NAME = 'einvault_session';

export interface EinVaultViewerSummary {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly role: 'admin' | 'member' | 'caretaker';
}

export interface EinVaultSessionViewer extends EinVaultViewerSummary {
  /** `null` means unrestricted (admin/member); a set means strict caretaker assignment scope. */
  readonly allowedCompanionIds: readonly string[] | null;
}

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

export interface ListPetsFilter {
  readonly species?: string;
  readonly includeArchived?: boolean;
  readonly search?: string;
  readonly limit?: number;
}

export interface ListUpcomingCareFilter {
  readonly petId?: string;
  readonly type?: string;
  readonly withinDays?: number;
  readonly includeOverdue?: boolean;
}

export interface UpcomingCareResult {
  readonly asOf: string;
  readonly initialized: boolean;
  readonly withinDays: number;
  readonly includeOverdue: boolean;
  readonly upcomingReminders: readonly PetReminderView[];
  readonly activeMedications: readonly PetMedicationView[];
}

function toIsoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Drizzle integer(..., { mode: 'timestamp' }) stores Unix epoch seconds.
    const ms = Math.abs(value) < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const asNum = Number(value);
    if (Number.isFinite(asNum) && /^\d+$/.test(value.trim())) {
      const ms = Math.abs(asNum) < 1e12 ? asNum * 1000 : asNum;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
  }
  return null;
}

function toStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toBool(value: unknown): boolean {
  return value === 1 || value === true || value === '1';
}

function toNum(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function todayLocalIso(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isMedicationCurrentlyActive(endedOn: string | null, todayIso: string): boolean {
  if (!endedOn) return true;
  return endedOn >= todayIso;
}

export function parseSessionCookieToken(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== EINVAULT_SESSION_COOKIE_NAME) continue;
    const value = part.slice(idx + 1).trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function isUserRole(value: unknown): value is 'admin' | 'member' | 'caretaker' {
  return value === 'admin' || value === 'member' || value === 'caretaker';
}

function createEmptySnapshot(asOf: string, initialized: boolean): EinVaultLiveSnapshot {
  return {
    asOf,
    initialized,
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

export class EinVaultPetsStore {
  constructor(private readonly dbPath: string) {}

  private withReadOnlyDb<T>(fn: (db: DatabaseSync) => T, fallback: T): T {
    if (!existsSync(this.dbPath)) {
      return fallback;
    }
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(this.dbPath);
      db.exec('PRAGMA busy_timeout = 5000; PRAGMA query_only = ON;');
      return fn(db);
    } catch {
      return fallback;
    } finally {
      try {
        db?.close();
      } catch {
        // Ignore close errors.
      }
    }
  }

  private hasTable(db: DatabaseSync, tableName: string): boolean {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(tableName) as { name?: string } | undefined;
    return row?.name === tableName;
  }

  private resolveViewerFromDb(
    db: DatabaseSync,
    cookieHeader: string | null | undefined,
    now: Date,
  ): EinVaultSessionViewer | null {
    const token = parseSessionCookieToken(cookieHeader);
    if (!token) {
      return null;
    }
    if (!this.hasTable(db, 'sessions') || !this.hasTable(db, 'users')) {
      return null;
    }
    const sessionId = hashSessionToken(token);
    const row = db
      .prepare(
        `SELECT s.expires_at, u.id AS user_id, u.username, u.display_name, u.role, u.is_active
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.id = ?
         LIMIT 1`,
      )
      .get(sessionId) as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    if (!toBool(row.is_active)) {
      return null;
    }
    const expiresIso = toIsoTimestamp(row.expires_at);
    if (!expiresIso || Date.parse(expiresIso) <= now.getTime()) {
      return null;
    }
    if (!isUserRole(row.role)) {
      return null;
    }
    const userId = String(row.user_id ?? '');
    const username = String(row.username ?? '');
    const displayName = String(row.display_name ?? username);
    if (!userId || !username) {
      return null;
    }
    if (row.role === 'caretaker') {
      if (!this.hasTable(db, 'companion_caretakers') || !this.hasTable(db, 'companions')) {
        return {
          userId,
          username,
          displayName,
          role: 'caretaker',
          allowedCompanionIds: [],
        };
      }
      const assigned = db
        .prepare(
          `SELECT c.id
           FROM companion_caretakers cc
           INNER JOIN companions c ON c.id = cc.companion_id
           WHERE cc.user_id = ? AND c.is_active = 1`,
        )
        .all(userId) as Array<{ id?: unknown }>;
      return {
        userId,
        username,
        displayName,
        role: 'caretaker',
        allowedCompanionIds: assigned.map((item) => String(item.id ?? '')).filter(Boolean),
      };
    }
    return {
      userId,
      username,
      displayName,
      role: row.role,
      allowedCompanionIds: null,
    };
  }

  resolveSessionViewer(
    cookieHeader: string | null | undefined,
    now = new Date(),
  ): EinVaultSessionViewer | null {
    return this.withReadOnlyDb((db) => this.resolveViewerFromDb(db, cookieHeader, now), null);
  }

  getLiveSnapshotForSession(
    cookieHeader: string | null | undefined,
    now = new Date(),
  ): EinVaultLiveSnapshot {
    const asOf = now.toISOString();
    const empty = createEmptySnapshot(asOf, false);
    return this.withReadOnlyDb((db) => {
      if (!this.hasTable(db, 'companions') || !this.hasTable(db, 'users')) {
        return empty;
      }
      const userRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt?: number } | undefined;
      const initialized = toNum(userRow?.cnt) > 0;
      const viewer = this.resolveViewerFromDb(db, cookieHeader, now);
      if (!viewer) {
        return createEmptySnapshot(asOf, initialized);
      }
      return this.readSnapshotFromDb(db, now, {
        authenticated: true,
        viewer: {
          userId: viewer.userId,
          username: viewer.username,
          displayName: viewer.displayName,
          role: viewer.role,
        },
        allowedCompanionIds:
          viewer.allowedCompanionIds === null ? null : new Set(viewer.allowedCompanionIds),
        caretakerSharedNotesOnly: viewer.role === 'caretaker',
      });
    }, empty);
  }

  getLiveSnapshot(now = new Date()): EinVaultLiveSnapshot {
    const asOf = now.toISOString();
    const empty = createEmptySnapshot(asOf, false);

    return this.withReadOnlyDb((db) => {
      if (!this.hasTable(db, 'companions') || !this.hasTable(db, 'users')) {
        return empty;
      }
      return this.readSnapshotFromDb(db, now, {
        authenticated: true,
        viewer: null,
        allowedCompanionIds: null,
        caretakerSharedNotesOnly: false,
      });
    }, empty);
  }

  private readSnapshotFromDb(
    db: DatabaseSync,
    now: Date,
    scope: {
      readonly authenticated: boolean;
      readonly viewer: EinVaultViewerSummary | null;
      readonly allowedCompanionIds: ReadonlySet<string> | null;
      readonly caretakerSharedNotesOnly: boolean;
    },
  ): EinVaultLiveSnapshot {
    const asOf = now.toISOString();
    const userRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt?: number } | undefined;
    const userCount = toNum(userRow?.cnt);
    const todayIso = todayLocalIso(now);
    const nowMs = now.getTime();
    const isAllowedCompanion = (companionId: string): boolean =>
      scope.allowedCompanionIds === null || scope.allowedCompanionIds.has(companionId);

    const companionRows = (
      db
        .prepare(
          `SELECT id, name, species, breed, dob, dob_approximate, homecoming_date, sex, weight_unit,
                  microchip, bio, feeding_schedule, walk_schedule, medication_schedule,
                  vet_name, vet_phone, vet_clinic, emergency_contact_name, emergency_contact_phone,
                  is_active, archived_at
           FROM companions
           ORDER BY is_active DESC, name COLLATE NOCASE ASC`,
        )
        .all() as Array<Record<string, unknown>>
    ).filter((row) => {
      const id = String(row.id ?? '');
      return Boolean(id) && isAllowedCompanion(id);
    });

    const petNameById = new Map<string, string>();
    for (const row of companionRows) {
      const id = String(row.id ?? '');
      if (id) petNameById.set(id, String(row.name ?? 'Unnamed Pet'));
    }

    const weights: PetWeightEntryView[] = this.hasTable(db, 'weight_entries')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, weight, unit, recorded_at, notes
               FROM weight_entries
               ORDER BY recorded_at DESC
               LIMIT 200`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => ({
            id: String(row.id ?? ''),
            companionId: String(row.companion_id ?? ''),
            weight: toNum(row.weight),
            unit: String(row.unit ?? 'lbs'),
            recordedAt: toIsoTimestamp(row.recorded_at) ?? asOf,
            notes: toStringOrNull(row.notes),
          }))
          .filter((entry) => entry.id && entry.companionId && isAllowedCompanion(entry.companionId))
      : [];

    const latestWeightByPet = new Map<string, PetWeightEntryView>();
    for (const w of weights) {
      if (!latestWeightByPet.has(w.companionId)) {
        latestWeightByPet.set(w.companionId, w);
      }
    }

    const healthEvents: PetHealthEventView[] = this.hasTable(db, 'health_events')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, type, title, notes, occurred_at, vet_name, vet_clinic, severity, resolved_at
               FROM health_events
               ORDER BY occurred_at DESC
               LIMIT 200`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => {
            const companionId = String(row.companion_id ?? '');
            return {
              id: String(row.id ?? ''),
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              type: String(row.type ?? 'other'),
              title: String(row.title ?? ''),
              notes: toStringOrNull(row.notes),
              occurredAt: toIsoTimestamp(row.occurred_at) ?? asOf,
              vetName: toStringOrNull(row.vet_name),
              vetClinic: toStringOrNull(row.vet_clinic),
              severity: toStringOrNull(row.severity),
              resolvedAt: toIsoTimestamp(row.resolved_at),
            };
          })
          .filter((ev) => ev.id && ev.companionId && isAllowedCompanion(ev.companionId))
      : [];

    const doseStatsByMed = new Map<string, { lastGivenAt: string | null; count: number }>();
    if (this.hasTable(db, 'medication_doses')) {
      const doseRows = db
        .prepare(
          `SELECT medication_id, MAX(given_at) AS last_given_at, COUNT(*) AS dose_count
           FROM medication_doses
           GROUP BY medication_id`,
        )
        .all() as Array<Record<string, unknown>>;
      for (const row of doseRows) {
        const medId = String(row.medication_id ?? '');
        if (medId) {
          doseStatsByMed.set(medId, {
            lastGivenAt: toIsoTimestamp(row.last_given_at),
            count: toNum(row.dose_count),
          });
        }
      }
    }

    const medications: PetMedicationView[] = this.hasTable(db, 'medications')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, name, dose, instructions, started_on, ended_on
               FROM medications
               ORDER BY CASE WHEN ended_on IS NULL OR ended_on >= ? THEN 0 ELSE 1 END, name COLLATE NOCASE ASC
               LIMIT 200`,
            )
            .all(todayIso) as Array<Record<string, unknown>>
        )
          .map((row) => {
            const id = String(row.id ?? '');
            const companionId = String(row.companion_id ?? '');
            const endedOn = toStringOrNull(row.ended_on);
            const stats = doseStatsByMed.get(id);
            return {
              id,
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              name: String(row.name ?? ''),
              dose: toStringOrNull(row.dose),
              instructions: toStringOrNull(row.instructions),
              startedOn: String(row.started_on ?? ''),
              endedOn,
              isActive: isMedicationCurrentlyActive(endedOn, todayIso),
              lastGivenAt: stats?.lastGivenAt ?? null,
              dosesLogged: stats?.count ?? 0,
            };
          })
          .filter((m) => m.id && m.companionId && isAllowedCompanion(m.companionId))
      : [];

    const reminders: PetReminderView[] = this.hasTable(db, 'reminders')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, title, description, type, due_at,
                      is_recurring, recurrence_unit, recurrence_interval, medication_id, completed_at
               FROM reminders
               WHERE completed_at IS NULL
               ORDER BY due_at ASC
               LIMIT 200`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => {
            const companionId = String(row.companion_id ?? '');
            const dueIso = toIsoTimestamp(row.due_at) ?? asOf;
            const dueMs = Date.parse(dueIso);
            const diffDays = Number.isFinite(dueMs)
              ? Math.ceil((dueMs - nowMs) / (24 * 60 * 60 * 1000))
              : 0;
            return {
              id: String(row.id ?? ''),
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              title: String(row.title ?? ''),
              description: toStringOrNull(row.description),
              type: String(row.type ?? 'other'),
              dueAt: dueIso,
              isRecurring: toBool(row.is_recurring),
              recurrenceUnit: toStringOrNull(row.recurrence_unit),
              recurrenceInterval:
                typeof row.recurrence_interval === 'number' ? row.recurrence_interval : null,
              medicationId: toStringOrNull(row.medication_id),
              completedAt: toIsoTimestamp(row.completed_at),
              isOverdue: Number.isFinite(dueMs) && dueMs < nowMs,
              daysUntilDue: diffDays,
            };
          })
          .filter((r) => r.id && r.companionId && isAllowedCompanion(r.companionId))
      : [];

    const dailyLogs: PetDailyLogView[] = this.hasTable(db, 'daily_events')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, type, notes, duration_minutes, logged_at
               FROM daily_events
               ORDER BY logged_at DESC
               LIMIT 100`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => {
            const companionId = String(row.companion_id ?? '');
            return {
              id: String(row.id ?? ''),
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              type: String(row.type ?? 'other'),
              notes: toStringOrNull(row.notes),
              durationMinutes:
                typeof row.duration_minutes === 'number' ? row.duration_minutes : null,
              loggedAt: toIsoTimestamp(row.logged_at) ?? asOf,
            };
          })
          .filter((log) => log.id && log.companionId && isAllowedCompanion(log.companionId))
      : [];

    const journalEntries: PetJournalEntryView[] = this.hasTable(db, 'journal_entries')
      ? (
          db
            .prepare(
              `SELECT companion_id, date, mood, body
               FROM journal_entries
               ORDER BY date DESC
               LIMIT 60`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => {
            const companionId = String(row.companion_id ?? '');
            return {
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              date: String(row.date ?? ''),
              mood: toStringOrNull(row.mood),
              body: String(row.body ?? '').trim().slice(0, 600),
            };
          })
          .filter((j) => j.companionId && j.date && isAllowedCompanion(j.companionId))
      : [];

    const notes: PetNoteView[] = this.hasTable(db, 'notes')
      ? (
          db
            .prepare(
              `SELECT id, companion_id, title, body, shared_with_caretakers, pinned
               FROM notes
               ORDER BY pinned DESC, updated_at DESC
               LIMIT 60`,
            )
            .all() as Array<Record<string, unknown>>
        )
          .map((row) => {
            const companionId = String(row.companion_id ?? '');
            return {
              id: String(row.id ?? ''),
              companionId,
              companionName: petNameById.get(companionId) ?? 'Unknown',
              title: String(row.title ?? ''),
              body: String(row.body ?? '').trim().slice(0, 600),
              sharedWithCaretakers: toBool(row.shared_with_caretakers),
              pinned: toBool(row.pinned),
            };
          })
          .filter(
            (n) =>
              n.id &&
              n.companionId &&
              isAllowedCompanion(n.companionId) &&
              (!scope.caretakerSharedNotesOnly || n.sharedWithCaretakers),
          )
      : [];

    const pets: PetProfileView[] = companionRows
      .map((row) => {
        const id = String(row.id ?? '');
        const latestW = latestWeightByPet.get(id);
        const petMeds = medications.filter((m) => m.companionId === id && m.isActive);
        const petReminders = reminders.filter((r) => r.companionId === id);
        const petEvents = healthEvents.filter((e) => e.companionId === id);
        const vacCount = petEvents.filter((e) => e.type === 'vaccination').length;
        const latestEvent = petEvents[0] ?? null;

        return {
          id,
          name: String(row.name ?? 'Unnamed Pet'),
          species: String(row.species ?? 'dog'),
          breed: toStringOrNull(row.breed),
          dob: toStringOrNull(row.dob),
          dobApproximate: toBool(row.dob_approximate),
          homecomingDate: toStringOrNull(row.homecoming_date),
          sex: toStringOrNull(row.sex),
          weightUnit: String(row.weight_unit ?? 'lbs'),
          microchip: toStringOrNull(row.microchip),
          bio: toStringOrNull(row.bio),
          feedingSchedule: toStringOrNull(row.feeding_schedule),
          walkSchedule: toStringOrNull(row.walk_schedule),
          medicationSchedule: toStringOrNull(row.medication_schedule),
          vetName: toStringOrNull(row.vet_name),
          vetPhone: toStringOrNull(row.vet_phone),
          vetClinic: toStringOrNull(row.vet_clinic),
          emergencyContactName: toStringOrNull(row.emergency_contact_name),
          emergencyContactPhone: toStringOrNull(row.emergency_contact_phone),
          isActive: toBool(row.is_active),
          archivedAt: toIsoTimestamp(row.archived_at),
          latestWeight: latestW
            ? { weight: latestW.weight, unit: latestW.unit, recordedAt: latestW.recordedAt }
            : null,
          activeMedicationCount: petMeds.length,
          openReminderCount: petReminders.length,
          vaccinationCount: vacCount,
          recentHealthEventTitle: latestEvent?.title ?? null,
          recentHealthEventAt: latestEvent?.occurredAt ?? null,
        };
      })
      .filter((pet) => pet.id);

    return {
      asOf,
      initialized: userCount > 0,
      authenticated: scope.authenticated,
      viewer: scope.viewer,
      userCount: scope.viewer?.role === 'caretaker' ? 0 : userCount,
      petCount: pets.length,
      activePetCount: pets.filter((p) => p.isActive).length,
      pets,
      healthEvents,
      medications,
      weights,
      reminders,
      dailyLogs,
      journalEntries,
      notes,
    };
  }

  listPets(filter: ListPetsFilter = {}, now = new Date()): {
    readonly asOf: string;
    readonly initialized: boolean;
    readonly totalCount: number;
    readonly pets: readonly PetProfileView[];
  } {
    const snapshot = this.getLiveSnapshot(now);
    const includeArchived = filter.includeArchived ?? false;
    const speciesNeedle = filter.species?.trim().toLowerCase() ?? '';
    const searchNeedle = filter.search?.trim().toLowerCase() ?? '';
    const limit = filter.limit ?? 100;

    const filtered = snapshot.pets.filter((pet) => {
      if (!includeArchived && !pet.isActive) return false;
      if (speciesNeedle && pet.species.toLowerCase() !== speciesNeedle) return false;
      if (searchNeedle) {
        const haystack = `${pet.name} ${pet.species} ${pet.breed ?? ''} ${pet.vetClinic ?? ''}`.toLowerCase();
        if (!haystack.includes(searchNeedle)) return false;
      }
      return true;
    });

    const sliced = filtered.slice(0, limit);
    return {
      asOf: snapshot.asOf,
      initialized: snapshot.initialized,
      totalCount: filtered.length,
      pets: sliced,
    };
  }

  listUpcomingCare(filter: ListUpcomingCareFilter = {}, now = new Date()): UpcomingCareResult {
    const snapshot = this.getLiveSnapshot(now);
    const withinDays = filter.withinDays ?? 30;
    const includeOverdue = filter.includeOverdue ?? true;
    const petId = filter.petId?.trim() ?? '';
    const typeNeedle = filter.type?.trim().toLowerCase() ?? '';
    const cutoffMs = now.getTime() + withinDays * 24 * 60 * 60 * 1000;
    const nowMs = now.getTime();

    const activePetIds = new Set(snapshot.pets.filter((p) => p.isActive).map((p) => p.id));

    const upcomingReminders = snapshot.reminders.filter((rem) => {
      if (!activePetIds.has(rem.companionId)) return false;
      if (petId && rem.companionId !== petId) return false;
      if (typeNeedle && rem.type.toLowerCase() !== typeNeedle) return false;
      const dueMs = Date.parse(rem.dueAt);
      if (!Number.isFinite(dueMs)) return false;
      if (dueMs < nowMs) return includeOverdue;
      return dueMs <= cutoffMs;
    });

    const activeMedications = snapshot.medications.filter((med) => {
      if (!med.isActive || !activePetIds.has(med.companionId)) return false;
      if (petId && med.companionId !== petId) return false;
      if (typeNeedle && typeNeedle !== 'medication') return false;
      return true;
    });

    return {
      asOf: snapshot.asOf,
      initialized: snapshot.initialized,
      withinDays,
      includeOverdue,
      upcomingReminders,
      activeMedications,
    };
  }
}
