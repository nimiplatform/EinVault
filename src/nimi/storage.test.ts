import { describe, expect, it } from 'vitest';
import {
	buildCareAssistantMessages,
	buildCompanionDossier,
	extractSuggestedReminders
} from './prompts';
import { createSeedVault } from './seed';
import {
	VAULT_STORAGE_KEY,
	advanceRecurringDueDate,
	buildLocalCaretakerSheet,
	computeCompanionCareStatus,
	computeMedicationSummary,
	computeSupplySummary,
	exportVaultJson,
	loadVault,
	parseVaultJson,
	saveVault
} from './storage';

function makeMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
	const map = new Map<string, string>();
	return {
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => {
			map.set(key, value);
		}
	};
}

describe('EinVault local-first storage & upstream domain integration', () => {
	const FIXED_NOW = new Date('2026-06-15T12:00:00Z');

	it('seeds sample companions on first launch and persists to storage', () => {
		const storage = makeMemoryStorage();
		const vault = loadVault(storage, FIXED_NOW);

		expect(vault.companions.length).toBeGreaterThanOrEqual(3);
		expect(vault.companions[0].name).toBe('Ein');
		expect(storage.getItem(VAULT_STORAGE_KEY)).toBeTruthy();

		vault.companions[0].breed = 'Data Corgi';
		saveVault(vault, storage);

		const reloaded = loadVault(storage, FIXED_NOW);
		expect(reloaded.companions[0].breed).toBe('Data Corgi');
	});

	it('recovers safely when stored JSON is corrupted', () => {
		const storage = makeMemoryStorage();
		storage.setItem(VAULT_STORAGE_KEY, '{broken json');

		const vault = loadVault(storage, FIXED_NOW);
		expect(vault.companions[0].name).toBe('Ein');
	});

	it('exports and re-imports JSON backup faithfully', () => {
		const seed = createSeedVault(FIXED_NOW);
		const json = exportVaultJson(seed);
		const parsed = parseVaultJson(json);

		expect(parsed).not.toBeNull();
		expect(parsed?.companions).toHaveLength(seed.companions.length);
		expect(parsed?.medications).toHaveLength(seed.medications.length);
		expect(parseVaultJson('{"schemaVersion":99}')).toBeNull();
	});

	it('derives companion care status using upstream careStatus rules', () => {
		const seed = createSeedVault(FIXED_NOW);
		// Ein has an open incident and an overdue reminder in seed data.
		expect(computeCompanionCareStatus('seed-comp-ein', seed, FIXED_NOW)).toBe('needs-attention');
		// Julia only has an upcoming reminder 18 days out.
		expect(computeCompanionCareStatus('seed-comp-julia', seed, FIXED_NOW)).toBe('up-to-date');
	});

	it('computes supply projections and low-stock flags via upstream supplies domain logic', () => {
		const seed = createSeedVault(FIXED_NOW);
		const apoquelSupply = seed.supplies.find((s) => s.id === 'sup-apoquel')!;
		const summary = computeSupplySummary(apoquelSupply, seed, FIXED_NOW);

		// Quantity 8 <= lowStockAt 10, daily use 1 tablet/day => 8 days left & runningLow
		expect(summary.daysLeft).toBe(8);
		expect(summary.runningLow).toBe(true);
		expect(summary.expired).toBe(false);

		const kibbleSupply = seed.supplies.find((s) => s.id === 'sup-kibble')!;
		const kibbleSummary = computeSupplySummary(kibbleSupply, seed, FIXED_NOW);
		// Stocked 24 days ago, lasts 30 days => 6 days left & runningLow (within 7/14d lead)
		expect(kibbleSummary.daysLeft).toBe(6);
		expect(kibbleSummary.runningLow).toBe(true);
	});

	it('computes active medication summaries and linked supply stock', () => {
		const seed = createSeedVault(FIXED_NOW);
		const apoquel = seed.medications.find((m) => m.id === 'med-ein-apoquel')!;
		const summary = computeMedicationSummary(apoquel, seed, FIXED_NOW);

		expect(summary.active).toBe(true);
		expect(summary.supply?.id).toBe('sup-apoquel');
		expect(summary.supply?.quantity).toBe(8);
	});

	it('clamps monthly day-of-month recurrence cleanly across short months', () => {
		const jan31 = {
			id: 'r1',
			companionId: 'seed-comp-ein',
			type: 'medication' as const,
			title: 'Monthly dose',
			description: '',
			dueAt: '2026-01-31T09:00:00.000Z',
			completedAt: null,
			isRecurring: true,
			recurrenceUnit: 'month' as const,
			recurrenceInterval: 1,
			recurrenceAnchor: 'day_of_month' as const,
			recurrenceAnchorValue: 31,
			medicationId: null
		};
		const nextIso = advanceRecurringDueDate(jan31, new Date('2026-01-31T08:00:00.000Z'));
		expect(nextIso.slice(0, 10)).toBe('2026-02-28');
	});

	it('builds CaretakerSheet with shared notes only (omits private owner notes)', () => {
		const seed = createSeedVault(FIXED_NOW);
		const ein = seed.companions[0];
		const sheet = buildLocalCaretakerSheet(ein, seed, FIXED_NOW);

		expect(sheet.companion.name).toBe('Ein');
		expect(sheet.vet?.name).toBe('Dr. Bacchus');
		expect(sheet.medications.length).toBe(2);
		expect(sheet.notes.some((n) => n.title === 'Notes for sitter')).toBe(true);
		expect(sheet.notes.some((n) => n.title === 'Questions for Dr. Bacchus')).toBe(false);
	});

	it('builds grounded AI Care Assistant messages and extracts checklist reminders', () => {
		const seed = createSeedVault(FIXED_NOW);
		const ein = seed.companions[0];
		const dossier = buildCompanionDossier(ein, seed, 'en', FIXED_NOW);

		expect(dossier).toContain('Ein');
		expect(dossier).toContain('Pembroke Welsh Corgi');
		expect(dossier).toContain('Apoquel 5.4mg');
		expect(dossier).toContain('Dr. Bacchus');

		const messages = buildCareAssistantMessages({
			companion: ein,
			data: seed,
			mode: 'vet-prep',
			extraInstructions: 'Focus on itchy ears',
			scannedDocumentText: 'Rabies Lot #RB-20418',
			locale: 'en',
			now: FIXED_NOW
		});

		expect(messages).toHaveLength(2);
		expect(messages[0].role).toBe('system');
		expect(messages[1].text).toContain('Focus on itchy ears');
		expect(messages[1].text).toContain('Rabies Lot #RB-20418');

		const extracted = extractSuggestedReminders(
			[
				'## Checklist',
				'- [ ] Refill **Apoquel 5.4mg** before running out',
				'- [ ] Schedule ear recheck with Dr. Bacchus',
				'- [x] Already completed item'
			].join('\n')
		);
		expect(extracted).toEqual([
			'Refill Apoquel 5.4mg before running out',
			'Schedule ear recheck with Dr. Bacchus'
		]);
	});
});
