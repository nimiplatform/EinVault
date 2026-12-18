import type { DailyEventType, Species, WeightUnit } from '#lib/activityTypes.js';
import type { HealthEventType, ReminderType } from '#lib/health.js';
import type { Locale } from '#lib/i18n/index.js';
import type { Severity } from '#lib/incidents.js';
import type { Mood } from '#lib/mood.js';
import type { RecurrenceAnchor, RecurrenceUnit } from '#lib/reminderRecurrence.js';
import type { SupplyKind } from '#lib/supplies.js';
import type { TimeFormat } from '#lib/timeFormat.js';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface LocalCompanion {
	id: string;
	name: string;
	species: Species;
	breed: string;
	sex: 'male' | 'female' | 'unknown';
	dob: string | null;
	dobApproximate: boolean;
	homecomingDate: string | null;
	weightUnit: WeightUnit;
	microchip: string;
	avatarUrl: string | null;
	bio: string;
	feedingSchedule: string;
	walkSchedule: string;
	vetName: string;
	vetClinic: string;
	vetPhone: string;
	emergencyContactName: string;
	emergencyContactPhone: string;
	ownerName: string;
	ownerPhone: string;
	isActive: boolean;
}

export interface LocalWeightEntry {
	id: string;
	companionId: string;
	weight: number;
	unit: WeightUnit;
	recordedAt: string; // ISO string
	notes: string;
}

export interface LocalHealthEvent {
	id: string;
	companionId: string;
	type: HealthEventType;
	title: string;
	at: string; // ISO string
	vetName: string;
	vetClinic: string;
	notes: string;
	costMinor: number | null;
	currency: string;
	resolved?: boolean;
	severity?: Severity;
}

export interface LocalDoseLog {
	id: string;
	givenAt: string; // ISO string
	note: string;
	source: 'manual' | 'reminder';
}

export interface LocalMedicationSchedule {
	unit: RecurrenceUnit;
	interval: number;
	anchor: RecurrenceAnchor;
	anchorValue: number | null;
	timeOfDay: string; // HH:mm
}

export interface LocalMedication {
	id: string;
	companionId: string;
	name: string;
	dose: string;
	instructions: string;
	startedOn: string; // YYYY-MM-DD
	endedOn: string | null; // YYYY-MM-DD
	supplyId: string | null;
	doseUnits: number;
	schedule: LocalMedicationSchedule[];
	doses: LocalDoseLog[];
}

export interface LocalSupply {
	id: string;
	name: string;
	kind: SupplyKind;
	unit: string;
	quantity: number | null;
	lastsDays: number | null;
	stockedOn: string | null; // YYYY-MM-DD
	stockedUnits: number;
	expiresOn: string | null; // YYYY-MM-DD
	lowStockAt: number | null;
	costMinor: number | null;
	currency: string;
	notes: string;
	companionIds: string[];
}

export interface LocalReminder {
	id: string;
	companionId: string;
	type: ReminderType;
	title: string;
	description: string;
	dueAt: string; // ISO string
	completedAt: string | null;
	isRecurring: boolean;
	recurrenceUnit: RecurrenceUnit | null;
	recurrenceInterval: number | null;
	recurrenceAnchor: RecurrenceAnchor | null;
	recurrenceAnchorValue: number | null;
	medicationId: string | null;
}

export interface LocalNote {
	id: string;
	companionId: string;
	title: string;
	body: string; // markdown
	pinned: boolean;
	sharedWithCaretakers: boolean;
	tags: string[];
	updatedAt: string; // ISO string
}

export interface LocalMoodEntry {
	id: string;
	companionId: string;
	date: string; // YYYY-MM-DD
	mood: Mood;
	note: string;
}

export interface LocalActivityLog {
	id: string;
	companionId: string;
	type: DailyEventType;
	at: string; // ISO string
	durationMinutes: number | null;
	note: string;
}

export interface VaultSettings {
	locale: Locale;
	theme: ThemePreference;
	currency: string;
	timeFormat: TimeFormat | null;
}

export interface EinVaultData {
	schemaVersion: 1;
	activeCompanionId: string;
	settings: VaultSettings;
	companions: LocalCompanion[];
	weights: LocalWeightEntry[];
	healthEvents: LocalHealthEvent[];
	medications: LocalMedication[];
	supplies: LocalSupply[];
	reminders: LocalReminder[];
	notes: LocalNote[];
	moods: LocalMoodEntry[];
	activities: LocalActivityLog[];
}
