import type { DailyEventType, WeightUnit } from '#lib/activityTypes.js';
import { localDateISO } from '#lib/date.js';
import type { HealthEventType, ReminderType } from '#lib/health.js';
import type { Locale } from '#lib/i18n/index.js';
import type { Severity } from '#lib/incidents.js';
import type { Mood } from '#lib/mood.js';
import type { RecurrenceAnchor, RecurrenceUnit } from '#lib/reminderRecurrence.js';
import type { SupplyKind } from '#lib/supplies.js';
import { createSeedVault } from './seed';
import {
	advanceRecurringDueDate,
	exportVaultJson,
	generateId,
	loadVault,
	parseVaultJson,
	saveVault
} from './storage';
import type {
	EinVaultData,
	LocalCompanion,
	LocalHealthEvent,
	LocalMedication,
	LocalNote,
	LocalReminder,
	LocalSupply,
	ThemePreference
} from './types';

function createVaultStore() {
	let data = $state<EinVaultData>(loadVault());

	function persist() {
		saveVault(data);
	}

	function applyTheme(theme: ThemePreference) {
		if (typeof document === 'undefined') return;
		const root = document.documentElement;
		const prefersDark =
			typeof window !== 'undefined' &&
			typeof window.matchMedia === 'function' &&
			window.matchMedia('(prefers-color-scheme: dark)').matches;
		const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
		root.classList.toggle('dark', isDark);
	}

	return {
		get data() {
			return data;
		},
		get activeCompanion(): LocalCompanion {
			return (
				data.companions.find((c) => c.id === data.activeCompanionId) ?? data.companions[0]
			);
		},
		applyTheme,
		setActiveCompanion(id: string) {
			if (data.companions.some((c) => c.id === id)) {
				data.activeCompanionId = id;
				persist();
			}
		},
		addCompanion(input: Omit<LocalCompanion, 'id' | 'isActive'>) {
			const companion: LocalCompanion = {
				...input,
				id: generateId('comp'),
				isActive: true
			};
			data.companions.push(companion);
			data.activeCompanionId = companion.id;
			persist();
			return companion;
		},
		updateCompanion(id: string, patch: Partial<Omit<LocalCompanion, 'id'>>) {
			const idx = data.companions.findIndex((c) => c.id === id);
			if (idx === -1) return;
			data.companions[idx] = { ...data.companions[idx], ...patch };
			persist();
		},
		deleteCompanion(id: string) {
			if (data.companions.length <= 1) return false;
			data.companions = data.companions.filter((c) => c.id !== id);
			data.weights = data.weights.filter((w) => w.companionId !== id);
			data.healthEvents = data.healthEvents.filter((h) => h.companionId !== id);
			data.medications = data.medications.filter((m) => m.companionId !== id);
			data.reminders = data.reminders.filter((r) => r.companionId !== id);
			data.notes = data.notes.filter((n) => n.companionId !== id);
			data.moods = data.moods.filter((m) => m.companionId !== id);
			data.activities = data.activities.filter((a) => a.companionId !== id);
			if (data.activeCompanionId === id) {
				data.activeCompanionId = data.companions[0].id;
			}
			persist();
			return true;
		},
		addWeight(input: {
			companionId: string;
			weight: number;
			unit: WeightUnit;
			recordedAt?: string;
			notes?: string;
		}) {
			data.weights.push({
				id: generateId('wt'),
				companionId: input.companionId,
				weight: input.weight,
				unit: input.unit,
				recordedAt: input.recordedAt ?? new Date().toISOString(),
				notes: input.notes?.trim() ?? ''
			});
			persist();
		},
		deleteWeight(id: string) {
			data.weights = data.weights.filter((w) => w.id !== id);
			persist();
		},
		addHealthEvent(input: {
			companionId: string;
			type: HealthEventType;
			title: string;
			at: string;
			vetName?: string;
			vetClinic?: string;
			notes?: string;
			costMinor?: number | null;
			severity?: Severity;
		}) {
			const evt: LocalHealthEvent = {
				id: generateId('he'),
				companionId: input.companionId,
				type: input.type,
				title: input.title.trim(),
				at: input.at,
				vetName: input.vetName?.trim() ?? '',
				vetClinic: input.vetClinic?.trim() ?? '',
				notes: input.notes?.trim() ?? '',
				costMinor: input.costMinor ?? null,
				currency: data.settings.currency,
				...(input.type === 'incident'
					? { resolved: false, severity: input.severity ?? 'mild' }
					: {})
			};
			data.healthEvents.push(evt);
			persist();
			return evt;
		},
		toggleIncidentResolved(id: string) {
			const evt = data.healthEvents.find((e) => e.id === id);
			if (!evt || evt.type !== 'incident') return;
			evt.resolved = !evt.resolved;
			persist();
		},
		deleteHealthEvent(id: string) {
			data.healthEvents = data.healthEvents.filter((e) => e.id !== id);
			persist();
		},
		addMedication(input: {
			companionId: string;
			name: string;
			dose: string;
			instructions: string;
			startedOn: string;
			endedOn: string | null;
			supplyId: string | null;
			doseUnits: number;
			frequency: 'daily' | 'weekly' | 'monthly' | 'as-needed';
			timeOfDay: string;
		}) {
			const schedule: LocalMedication['schedule'] =
				input.frequency === 'as-needed'
					? []
					: [
							{
								unit:
									input.frequency === 'daily'
										? 'day'
										: input.frequency === 'weekly'
											? 'week'
											: 'month',
								interval: 1,
								anchor: input.frequency === 'monthly' ? 'day_of_month' : 'interval',
								anchorValue: input.frequency === 'monthly' ? new Date().getDate() : null,
								timeOfDay: input.timeOfDay || '08:00'
							}
						];
			const med: LocalMedication = {
				id: generateId('med'),
				companionId: input.companionId,
				name: input.name.trim(),
				dose: input.dose.trim(),
				instructions: input.instructions.trim(),
				startedOn: input.startedOn,
				endedOn: input.endedOn || null,
				supplyId: input.supplyId || null,
				doseUnits: Math.max(0.25, input.doseUnits || 1),
				schedule,
				doses: []
			};
			data.medications.push(med);
			persist();
			return med;
		},
		markMedicationGiven(medId: string, note = '') {
			const med = data.medications.find((m) => m.id === medId);
			if (!med) return;
			const now = new Date();
			med.doses.push({
				id: generateId('dose'),
				givenAt: now.toISOString(),
				note: note.trim(),
				source: 'manual'
			});

			if (med.supplyId) {
				const supply = data.supplies.find((s) => s.id === med.supplyId);
				if (supply && supply.kind === 'counted' && supply.quantity !== null) {
					supply.quantity = Math.max(
						0,
						Math.round((supply.quantity - med.doseUnits) * 100) / 100
					);
				}
			}

			// Advance linked dose reminder if due today or overdue
			const linkedRem = data.reminders.find(
				(r) => r.medicationId === med.id && !r.completedAt
			);
			if (linkedRem) {
				if (linkedRem.isRecurring) {
					linkedRem.dueAt = advanceRecurringDueDate(linkedRem, now);
				} else {
					linkedRem.completedAt = now.toISOString();
				}
			}

			persist();
		},
		deleteMedication(id: string) {
			data.medications = data.medications.filter((m) => m.id !== id);
			persist();
		},
		addSupply(input: {
			name: string;
			kind: SupplyKind;
			unit: string;
			quantity: number | null;
			lastsDays: number | null;
			stockedOn: string | null;
			stockedUnits: number;
			expiresOn: string | null;
			lowStockAt: number | null;
			costMinor: number | null;
			notes: string;
			companionIds: string[];
		}) {
			const sup: LocalSupply = {
				id: generateId('sup'),
				name: input.name.trim(),
				kind: input.kind,
				unit: input.unit.trim(),
				quantity: input.kind === 'counted' ? input.quantity ?? 0 : null,
				lastsDays: input.kind === 'duration' ? input.lastsDays ?? 30 : null,
				stockedOn: input.stockedOn || localDateISO(new Date()),
				stockedUnits: Math.max(1, input.stockedUnits || 1),
				expiresOn: input.expiresOn || null,
				lowStockAt: input.kind === 'counted' ? input.lowStockAt : null,
				costMinor: input.costMinor,
				currency: data.settings.currency,
				notes: input.notes.trim(),
				companionIds:
					input.companionIds.length > 0
						? input.companionIds
						: [data.activeCompanionId]
			};
			data.supplies.push(sup);
			persist();
			return sup;
		},
		adjustSupplyQuantity(id: string, delta: number) {
			const sup = data.supplies.find((s) => s.id === id);
			if (!sup || sup.kind !== 'counted') return;
			const next = Math.max(0, Math.round(((sup.quantity ?? 0) + delta) * 100) / 100);
			sup.quantity = next;
			if (delta > 0) sup.stockedOn = localDateISO(new Date());
			persist();
		},
		restockDurationSupply(id: string) {
			const sup = data.supplies.find((s) => s.id === id);
			if (!sup || sup.kind !== 'duration') return;
			sup.stockedOn = localDateISO(new Date());
			sup.stockedUnits = 1;
			persist();
		},
		deleteSupply(id: string) {
			data.supplies = data.supplies.filter((s) => s.id !== id);
			for (const med of data.medications) {
				if (med.supplyId === id) med.supplyId = null;
			}
			persist();
		},
		addReminder(input: {
			companionId: string;
			type: ReminderType;
			title: string;
			description?: string;
			dueAt: string;
			isRecurring?: boolean;
			recurrenceUnit?: RecurrenceUnit | null;
			recurrenceInterval?: number | null;
			recurrenceAnchor?: RecurrenceAnchor | null;
			recurrenceAnchorValue?: number | null;
			medicationId?: string | null;
		}) {
			const rem: LocalReminder = {
				id: generateId('rem'),
				companionId: input.companionId,
				type: input.type,
				title: input.title.trim(),
				description: input.description?.trim() ?? '',
				dueAt: input.dueAt,
				completedAt: null,
				isRecurring: Boolean(input.isRecurring),
				recurrenceUnit: input.isRecurring ? input.recurrenceUnit ?? 'week' : null,
				recurrenceInterval: input.isRecurring ? Math.max(1, input.recurrenceInterval ?? 1) : null,
				recurrenceAnchor: input.isRecurring ? input.recurrenceAnchor ?? 'interval' : null,
				recurrenceAnchorValue: input.isRecurring ? input.recurrenceAnchorValue ?? null : null,
				medicationId: input.medicationId ?? null
			};
			data.reminders.push(rem);
			persist();
			return rem;
		},
		completeReminder(id: string) {
			const rem = data.reminders.find((r) => r.id === id);
			if (!rem) return;
			const now = new Date();
			if (rem.isRecurring) {
				rem.dueAt = advanceRecurringDueDate(rem, now);
			} else {
				rem.completedAt = now.toISOString();
			}
			persist();
		},
		deleteReminder(id: string) {
			data.reminders = data.reminders.filter((r) => r.id !== id);
			persist();
		},
		addNote(input: {
			companionId: string;
			title: string;
			body: string;
			pinned?: boolean;
			sharedWithCaretakers?: boolean;
			tags?: string[];
		}) {
			const note: LocalNote = {
				id: generateId('note'),
				companionId: input.companionId,
				title: input.title.trim(),
				body: input.body.trim(),
				pinned: Boolean(input.pinned),
				sharedWithCaretakers: Boolean(input.sharedWithCaretakers),
				tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
				updatedAt: new Date().toISOString()
			};
			data.notes.unshift(note);
			persist();
			return note;
		},
		toggleNotePinned(id: string) {
			const note = data.notes.find((n) => n.id === id);
			if (!note) return;
			note.pinned = !note.pinned;
			note.updatedAt = new Date().toISOString();
			persist();
		},
		toggleNoteShared(id: string) {
			const note = data.notes.find((n) => n.id === id);
			if (!note) return;
			note.sharedWithCaretakers = !note.sharedWithCaretakers;
			note.updatedAt = new Date().toISOString();
			persist();
		},
		deleteNote(id: string) {
			data.notes = data.notes.filter((n) => n.id !== id);
			persist();
		},
		setMoodForDay(companionId: string, date: string, mood: Mood, note = '') {
			const existing = data.moods.find(
				(m) => m.companionId === companionId && m.date === date
			);
			if (existing) {
				existing.mood = mood;
				if (note.trim()) existing.note = note.trim();
			} else {
				data.moods.push({
					id: generateId('mood'),
					companionId,
					date,
					mood,
					note: note.trim()
				});
			}
			persist();
		},
		logActivity(
			companionId: string,
			type: DailyEventType,
			durationMinutes: number | null = null,
			note = ''
		) {
			data.activities.unshift({
				id: generateId('act'),
				companionId,
				type,
				at: new Date().toISOString(),
				durationMinutes,
				note: note.trim()
			});
			persist();
		},
		setLocale(locale: Locale) {
			data.settings.locale = locale;
			persist();
		},
		setTheme(theme: ThemePreference) {
			data.settings.theme = theme;
			applyTheme(theme);
			persist();
		},
		exportJson(): string {
			return exportVaultJson(data);
		},
		importJson(raw: string): { ok: boolean; error?: string } {
			const parsed = parseVaultJson(raw);
			if (!parsed) {
				return { ok: false, error: 'Invalid EinVault JSON backup file.' };
			}
			data = parsed;
			applyTheme(data.settings.theme);
			persist();
			return { ok: true };
		},
		resetToSampleData() {
			data = createSeedVault(new Date());
			applyTheme(data.settings.theme);
			persist();
		}
	};
}

export const vaultStore = createVaultStore();
