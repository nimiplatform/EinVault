import { careStatus, type CareStatus } from '#lib/careStatus.js';
import type { CaretakerSheet, SheetMedication, SheetNote } from '#lib/caretakerSheet.js';
import { addDaysYmd, localDateISO } from '#lib/date.js';
import {
	doseCovered,
	isMedicationActive,
	type MedicationScheduleItem,
	type MedicationSummary
} from '#lib/medications.js';
import { clampDayOfMonth } from '#lib/reminderRecurrence.js';
import {
	dailyUse,
	projectRunOut,
	supplyAttention,
	type SupplySummary
} from '#lib/supplies.js';
import type { WeightPoint } from '#lib/weightChart.js';
import { createSeedVault } from './seed';
import type {
	EinVaultData,
	LocalCompanion,
	LocalMedication,
	LocalReminder,
	LocalSupply
} from './types';

export const VAULT_STORAGE_KEY = 'einvault.local.v1';

const RUN_OUT_LEADS = [14, 7, 3, 1];
const EXPIRY_LEADS = [30, 14, 7];

export function generateId(prefix: string): string {
	const rand = Math.random().toString(36).slice(2, 8);
	return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function loadVault(
	storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof window !== 'undefined'
		? window.localStorage
		: null,
	now: Date = new Date()
): EinVaultData {
	if (!storage) return createSeedVault(now);
	try {
		const raw = storage.getItem(VAULT_STORAGE_KEY);
		if (!raw) {
			const seeded = createSeedVault(now);
			storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(seeded));
			return seeded;
		}
		const parsed = parseVaultJson(raw);
		if (parsed) return parsed;
	} catch {
		// Corrupted local storage — fall back safely without throwing.
	}
	return createSeedVault(now);
}

export function saveVault(
	data: EinVaultData,
	storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined'
		? window.localStorage
		: null
): void {
	if (!storage) return;
	try {
		storage.setItem(VAULT_STORAGE_KEY, JSON.stringify(data));
	} catch {
		// Ignore quota errors gracefully; in-memory state stays intact.
	}
}

export function exportVaultJson(data: EinVaultData): string {
	return JSON.stringify(data, null, 2);
}

export function parseVaultJson(raw: string): EinVaultData | null {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
		const rec = parsed as Partial<EinVaultData>;
		if (rec.schemaVersion !== 1 || !Array.isArray(rec.companions) || rec.companions.length === 0) {
			return null;
		}
		const activeId =
			typeof rec.activeCompanionId === 'string' &&
			rec.companions.some((c) => c.id === rec.activeCompanionId)
				? rec.activeCompanionId
				: rec.companions[0].id;

		return {
			schemaVersion: 1,
			activeCompanionId: activeId,
			settings: {
				locale: rec.settings?.locale ?? 'en',
				theme: rec.settings?.theme ?? 'system',
				currency: rec.settings?.currency ?? 'USD',
				timeFormat: rec.settings?.timeFormat ?? null
			},
			companions: rec.companions,
			weights: Array.isArray(rec.weights) ? rec.weights : [],
			healthEvents: Array.isArray(rec.healthEvents) ? rec.healthEvents : [],
			medications: Array.isArray(rec.medications) ? rec.medications : [],
			supplies: Array.isArray(rec.supplies) ? rec.supplies : [],
			reminders: Array.isArray(rec.reminders) ? rec.reminders : [],
			notes: Array.isArray(rec.notes) ? rec.notes : [],
			moods: Array.isArray(rec.moods) ? rec.moods : [],
			activities: Array.isArray(rec.activities) ? rec.activities : []
		};
	} catch {
		return null;
	}
}

export function scheduleItemsForMedication(
	med: LocalMedication,
	now: Date = new Date()
): MedicationScheduleItem[] {
	return med.schedule.map((s) => {
		const [hStr, mStr] = (s.timeOfDay || '09:00').split(':');
		const due = new Date(now);
		due.setHours(Number(hStr) || 9, Number(mStr) || 0, 0, 0);
		return {
			unit: s.unit,
			interval: s.interval,
			anchor: s.anchor,
			anchorValue: s.anchorValue,
			dueAt: due
		};
	});
}

export function computeSupplySummary(
	supply: LocalSupply,
	data: EinVaultData,
	now: Date = new Date()
): SupplySummary {
	const today = localDateISO(now);
	const linkedMeds = data.medications.filter(
		(m) => m.supplyId === supply.id && isMedicationActive(m.endedOn, today)
	);
	const series = linkedMeds.flatMap((m) =>
		m.schedule.map((s) => ({
			doseUnits: m.doseUnits,
			unit: s.unit,
			interval: s.interval
		}))
	);
	const daily = dailyUse(series);
	const projection = projectRunOut(
		{
			kind: supply.kind,
			quantity: supply.quantity,
			lastsDays: supply.lastsDays,
			stockedOn: supply.stockedOn,
			stockedUnits: supply.stockedUnits
		},
		daily,
		today
	);
	const attention = supplyAttention(
		{
			kind: supply.kind,
			quantity: supply.quantity,
			lowStockAt: supply.lowStockAt,
			expiresOn: supply.expiresOn,
			daysLeft: projection?.daysLeft ?? null
		},
		RUN_OUT_LEADS,
		EXPIRY_LEADS,
		today
	);
	const unitsLeft =
		supply.kind === 'duration' && supply.lastsDays && projection
			? Math.ceil(projection.daysLeft / supply.lastsDays)
			: null;

	return {
		id: supply.id,
		name: supply.name,
		kind: supply.kind,
		unit: supply.unit || null,
		quantity: supply.quantity,
		lastsDays: supply.lastsDays,
		stockedOn: supply.stockedOn,
		expiresOn: supply.expiresOn,
		alertsEnabled: true,
		lowStockAt: supply.lowStockAt,
		runOutOn: projection?.runOutOn ?? null,
		daysLeft: projection?.daysLeft ?? null,
		unitsLeft,
		runningLow: attention.runningLow,
		expiring: attention.expiring,
		expired: attention.expired,
		companions: data.companions
			.filter((c) => supply.companionIds.includes(c.id))
			.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive }))
	};
}

export function computeMedicationSummary(
	med: LocalMedication,
	data: EinVaultData,
	now: Date = new Date()
): MedicationSummary {
	const today = localDateISO(now);
	const active = isMedicationActive(med.endedOn, today);
	const sortedDoses = [...med.doses].sort(
		(a, b) => new Date(b.givenAt).getTime() - new Date(a.givenAt).getTime()
	);
	const latestDose = sortedDoses[0] ?? null;

	const openReminders = data.reminders
		.filter((r) => r.medicationId === med.id && !r.completedAt)
		.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
	const nextDueAt = openReminders[0] ? new Date(openReminders[0].dueAt) : null;

	const rawSupply = med.supplyId ? data.supplies.find((s) => s.id === med.supplyId) ?? null : null;
	const supplySummary = rawSupply ? computeSupplySummary(rawSupply, data, now) : null;

	return {
		id: med.id,
		companionId: med.companionId,
		name: med.name,
		dose: med.dose || null,
		instructions: med.instructions || null,
		startedOn: med.startedOn,
		endedOn: med.endedOn,
		active,
		nextDueAt,
		lastGiven: latestDose
			? {
					at: new Date(latestDose.givenAt),
					by: { displayName: 'You' }
				}
			: null,
		schedule: scheduleItemsForMedication(med, now),
		doseUnits: med.doseUnits,
		supply: supplySummary
			? {
					id: supplySummary.id,
					name: supplySummary.name,
					quantity: supplySummary.quantity ?? 0,
					unit: supplySummary.unit,
					daysLeft: supplySummary.daysLeft
				}
			: null
	};
}

export function isMedicationCoveredNow(
	med: LocalMedication,
	data: EinVaultData,
	now: Date = new Date()
): boolean {
	const summary = computeMedicationSummary(med, data, now);
	return doseCovered(summary, now);
}

export function computeCompanionCareStatus(
	companionId: string,
	data: EinVaultData,
	now: Date = new Date()
): CareStatus {
	const reminders = data.reminders
		.filter((r) => r.companionId === companionId)
		.map((r) => ({
			dueAt: new Date(r.dueAt),
			completedAt: r.completedAt ? new Date(r.completedAt) : null
		}));
	const openIncidents = data.healthEvents.filter(
		(e) => e.companionId === companionId && e.type === 'incident' && !e.resolved
	).length;
	return careStatus(reminders, now, openIncidents);
}

export function weightPointsForCompanion(companionId: string, data: EinVaultData): WeightPoint[] {
	return data.weights
		.filter((w) => w.companionId === companionId)
		.sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())
		.map((w) => ({
			recordedAt: new Date(w.recordedAt),
			weight: w.weight,
			unit: w.unit
		}));
}

export function advanceRecurringDueDate(reminder: LocalReminder, now: Date = new Date()): string {
	const base = new Date(reminder.dueAt);
	const effective = base.getTime() < now.getTime() ? new Date(now) : new Date(base);
	effective.setHours(base.getHours(), base.getMinutes(), 0, 0);

	const interval = Math.max(1, reminder.recurrenceInterval ?? 1);
	const unit = reminder.recurrenceUnit ?? 'day';

	if (unit === 'day') {
		const nextYmd = addDaysYmd(localDateISO(effective), interval);
		const [y, m, d] = nextYmd.split('-').map(Number);
		effective.setFullYear(y, m - 1, d);
		return effective.toISOString();
	}
	if (unit === 'week') {
		const nextYmd = addDaysYmd(localDateISO(effective), interval * 7);
		const [y, m, d] = nextYmd.split('-').map(Number);
		effective.setFullYear(y, m - 1, d);
		return effective.toISOString();
	}
	if (unit === 'month') {
		const targetMonth = effective.getMonth() + interval;
		const year = effective.getFullYear() + Math.floor(targetMonth / 12);
		const monthIdx = ((targetMonth % 12) + 12) % 12;
		const desiredDay =
			reminder.recurrenceAnchor === 'day_of_month' && reminder.recurrenceAnchorValue
				? reminder.recurrenceAnchorValue
				: effective.getDate();
		const clampedDay = clampDayOfMonth(year, monthIdx, desiredDay);
		effective.setFullYear(year, monthIdx, clampedDay);
		return effective.toISOString();
	}
	const nextYear = effective.getFullYear() + interval;
	const clampedDay = clampDayOfMonth(nextYear, effective.getMonth(), effective.getDate());
	effective.setFullYear(nextYear, effective.getMonth(), clampedDay);
	return effective.toISOString();
}

export function buildLocalCaretakerSheet(
	companion: LocalCompanion,
	data: EinVaultData,
	now: Date = new Date()
): CaretakerSheet {
	const today = localDateISO(now);
	const points = weightPointsForCompanion(companion.id, data);
	const latest = points.at(-1) ?? null;

	const activeMeds: SheetMedication[] = data.medications
		.filter((m) => m.companionId === companion.id && isMedicationActive(m.endedOn, today))
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((m) => ({
			id: m.id,
			name: m.name,
			dose: m.dose || null,
			instructions: m.instructions || null,
			schedule: scheduleItemsForMedication(m, now)
		}));

	const sharedNotes: SheetNote[] = data.notes
		.filter((n) => n.companionId === companion.id && n.sharedWithCaretakers)
		.sort((a, b) => Number(b.pinned) - Number(a.pinned))
		.map((n) => ({
			id: n.id,
			title: n.title,
			body: n.body,
			pinned: n.pinned,
			tags: n.tags,
			media: []
		}));

	const openIncidents = data.healthEvents
		.filter((e) => e.companionId === companion.id && e.type === 'incident' && !e.resolved)
		.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
		.map((e) => {
			const occurredAt = new Date(e.at);
			return {
				id: e.id,
				companionId: e.companionId,
				title: e.title,
				occurredAt,
				currentSeverity: e.severity ?? 'mild',
				lastActivityAt: occurredAt,
				latestUpdate: e.notes ? { body: e.notes, occurredAt } : null
			};
		});

	return {
		companion: {
			id: companion.id,
			name: companion.name,
			species: companion.species,
			breed: companion.breed || null,
			sex: companion.sex || null,
			dob: companion.dob,
			dobApproximate: companion.dobApproximate,
			homecomingDate: companion.homecomingDate,
			microchip: companion.microchip || null,
			avatarPath: companion.avatarUrl
		},
		latestWeight: latest
			? { weight: latest.weight, unit: latest.unit, recordedAt: latest.recordedAt }
			: null,
		schedules: {
			feeding: companion.feedingSchedule || null,
			walk: companion.walkSchedule || null
		},
		medications: activeMeds,
		vet:
			companion.vetName || companion.vetClinic || companion.vetPhone
				? {
						name: companion.vetName || null,
						clinic: companion.vetClinic || null,
						phone: companion.vetPhone || null
					}
				: null,
		emergency:
			companion.emergencyContactName || companion.emergencyContactPhone
				? {
						name: companion.emergencyContactName || null,
						phone: companion.emergencyContactPhone || null
					}
				: null,
		owners:
			companion.ownerName && companion.ownerPhone
				? [
						{
							id: 'local-owner',
							displayName: companion.ownerName,
							phone: companion.ownerPhone,
							email: null
						}
					]
				: [],
		notes: sharedNotes,
		openIncidents
	};
}
