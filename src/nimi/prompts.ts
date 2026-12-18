import { formatAge } from '#lib/age.js';
import { localDateISO } from '#lib/date.js';
import type { Locale } from '#lib/i18n/index.js';
import { formatMedicationSchedule, isMedicationActive } from '#lib/medications.js';
import { reminderBuckets } from '#lib/reminderBuckets.js';
import { formatRecurrence } from '#lib/reminderRecurrence.js';
import { supplyStockLine } from '#lib/supplies.js';
import { convertWeight, percentChange } from '#lib/weightChart.js';
import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import {
	computeCompanionCareStatus,
	computeSupplySummary,
	scheduleItemsForMedication,
	weightPointsForCompanion
} from './storage';
import type { EinVaultData, LocalCompanion } from './types';

export type CareAssistantMode = 'sitter-handoff' | 'vet-prep' | 'wellness-checklist';

export interface CarePromptContext {
	companion: LocalCompanion;
	data: EinVaultData;
	mode: CareAssistantMode;
	extraInstructions?: string;
	scannedDocumentText?: string;
	locale?: Locale;
	now?: Date;
}

export function buildCompanionDossier(
	companion: LocalCompanion,
	data: EinVaultData,
	locale: Locale = 'en',
	now: Date = new Date()
): string {
	const today = localDateISO(now);
	const age = formatAge(companion.dob, locale, {
		today,
		approximate: companion.dobApproximate
	});
	const status = computeCompanionCareStatus(companion.id, data, now);
	const points = weightPointsForCompanion(companion.id, data);
	const normalizedWeights = points.map((p) => ({
		...p,
		weight: Math.round(convertWeight(p.weight, p.unit, companion.weightUnit) * 10) / 10,
		unit: companion.weightUnit
	}));
	const latestWeight = normalizedWeights.at(-1);
	const pct = percentChange(normalizedWeights);

	const activeMeds = data.medications.filter(
		(m) => m.companionId === companion.id && isMedicationActive(m.endedOn, today)
	);
	const recentHealth = data.healthEvents
		.filter((e) => e.companionId === companion.id)
		.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
		.slice(0, 8);
	const openReminders = data.reminders
		.filter((r) => r.companionId === companion.id && !r.completedAt)
		.map((r) => ({ ...r, dueAtDate: new Date(r.dueAt) }));
	const buckets = reminderBuckets(
		openReminders.map((r) => ({ id: r.id, dueAt: r.dueAtDate, item: r })),
		now
	);
	const linkedSupplies = data.supplies
		.filter((s) => s.companionIds.includes(companion.id))
		.map((s) => computeSupplySummary(s, data, now));
	const petNotes = data.notes
		.filter((n) => n.companionId === companion.id)
		.sort((a, b) => Number(b.pinned) - Number(a.pinned))
		.slice(0, 6);
	const recentMoods = data.moods
		.filter((m) => m.companionId === companion.id)
		.sort((a, b) => b.date.localeCompare(a.date))
		.slice(0, 7);

	const lines: string[] = [
		`Pet Name: ${companion.name}`,
		`Species & Breed: ${companion.species}${companion.breed ? ` (${companion.breed})` : ''}, sex: ${companion.sex}`,
		`Age: ${age ?? 'unknown'}${companion.dob ? ` (DOB: ${companion.dob}${companion.dobApproximate ? ', approx.' : ''})` : ''}`,
		`Microchip: ${companion.microchip || 'not recorded'}`,
		`Care Status Today (${today}): ${status}`,
		`Latest Weight: ${
			latestWeight
				? `${latestWeight.weight} ${latestWeight.unit} on ${latestWeight.recordedAt.toISOString().slice(0, 10)}${
						pct !== null ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% over ${normalizedWeights.length} readings)` : ''
					}`
				: 'none recorded'
		}`,
		'',
		'Contacts:',
		`- Veterinarian: ${companion.vetName || 'n/a'} · ${companion.vetClinic || 'n/a'} · ${companion.vetPhone || 'n/a'}`,
		`- Emergency Contact: ${companion.emergencyContactName || 'n/a'} · ${companion.emergencyContactPhone || 'n/a'}`,
		`- Owner: ${companion.ownerName || 'n/a'} · ${companion.ownerPhone || 'n/a'}`,
		'',
		'Daily Routine:',
		`- Feeding: ${companion.feedingSchedule || 'not specified'}`,
		`- Walks / Activity / Litter: ${companion.walkSchedule || 'not specified'}`,
		`- Bio / Temperament: ${companion.bio || 'not specified'}`,
		'',
		'Active Medications:',
		...(activeMeds.length > 0
			? activeMeds.map((m) => {
					const sched = formatMedicationSchedule(scheduleItemsForMedication(m, now), locale);
					return `- ${m.name} (${m.dose || 'dose not specified'})${sched ? ` — ${sched}` : ''}${m.instructions ? ` — Instructions: ${m.instructions}` : ''}`;
				})
			: ['- None currently active']),
		'',
		'Recent Health Events, Vaccines & Open Incidents:',
		...(recentHealth.length > 0
			? recentHealth.map(
					(e) =>
						`- [${e.type}${e.type === 'incident' ? (e.resolved ? ', resolved' : ', OPEN') : ''}] ${e.at.slice(0, 10)}: ${e.title}${e.notes ? ` — ${e.notes}` : ''}`
				)
			: ['- None recorded']),
		'',
		'Open Reminders:',
		...[
			...buckets.overdue.map((b) => `- [OVERDUE ${b.dueAt.toISOString().slice(0, 10)}] ${b.item.title}`),
			...buckets.today.map((b) => `- [TODAY] ${b.item.title}`),
			...buckets.upcoming.slice(0, 5).map((b) => {
				const rec = formatRecurrence(b.item, locale, 'short');
				return `- [UPCOMING ${b.dueAt.toISOString().slice(0, 10)}${rec ? `, ${rec}` : ''}] ${b.item.title}`;
			})
		],
		...(openReminders.length === 0 ? ['- None open'] : []),
		'',
		'Supplies Stock:',
		...(linkedSupplies.length > 0
			? linkedSupplies.map(
					(s) =>
						`- ${s.name}: ${supplyStockLine(locale, s)}${s.runningLow ? ' [RUNNING LOW]' : ''}${s.expiring ? ' [EXPIRING SOON]' : ''}`
				)
			: ['- None tracked']),
		'',
		'Recent Mood Logs:',
		...(recentMoods.length > 0
			? recentMoods.map((m) => `- ${m.date}: ${m.mood}${m.note ? ` (${m.note})` : ''}`)
			: ['- None recorded']),
		'',
		'Caretaker & Owner Notes:',
		...(petNotes.length > 0
			? petNotes.map(
					(n) => `- ${n.title}${n.sharedWithCaretakers ? ' [Shared with sitter]' : ' [Owner note]'}: ${n.body}`
				)
			: ['- None'])
	];

	return lines.join('\n');
}

export function buildCareAssistantMessages(ctx: CarePromptContext): NimiLocalAppTextMessage[] {
	const locale = ctx.locale ?? ctx.data.settings.locale ?? 'en';
	const dossier = buildCompanionDossier(ctx.companion, ctx.data, locale, ctx.now ?? new Date());
	const isZh = locale === 'zh-CN';

	const modeDirective: Record<CareAssistantMode, string> = {
		'sitter-handoff': isZh
			? '任务：根据下方真实宠物档案，生成一份清晰、温暖、适合直接打印交接的【宠物寄养照护卡】（Markdown 格式）。包含：紧急与兽医联系方式、每日喂食与活动/猫砂安排、当前用药与剂量时间、性格习惯与注意事项、近期即将到期的提醒。绝不编造档案中不存在的剂量或电话。'
			: 'Task: Write a warm, scannable, print-ready **Pet Sitter Handoff Card** in clean Markdown grounded strictly in the records below. Include sections for: Emergency & Vet Contacts, Feeding & Daily Routine, Active Medications & Dosing Instructions, Personality Quirks & House Rules, and Upcoming Reminders During the Stay. Never invent doses, phone numbers, or allergies not present in the record.',
		'vet-prep': isZh
			? '任务：根据下方真实宠物档案，生成一份简洁专业的【兽医看诊准备摘要】（Markdown 格式）。包含：基本体征与体重趋势变化、近期疫苗与病史、当前用药与库存情况、未解决的症状/事件与情绪波动、以及 3–5 条建议向兽医确认的问题清单。保持非诊断性，明确仅作看诊准备参考。'
			: 'Task: Write a clear, concise **Vet Visit Prep Summary** in clean Markdown grounded strictly in the records below. Include: Companion Snapshot & Weight Trend, Active Medications & Recent Vaccines, Open Symptoms/Incidents & Recent Mood Pattern, and 3–5 Practical Questions to Ask the Vet. Keep it non-diagnostic and factual — never prescribe treatment or contradict the pet’s recorded data.',
		'wellness-checklist': isZh
			? '任务：根据下方真实宠物档案，整理一份可执行的【健康与照护清单】（Markdown 复选框 `- [ ] ...` 列表）。优先覆盖已逾期/今日提醒、库存偏低或临期用品、疫苗/复诊跟进以及符合该物种的日常照护建议。'
			: 'Task: Create an actionable **Care & Wellness Checklist** in clean Markdown using `- [ ]` checkbox items grounded strictly in the records below. Prioritize overdue/today reminders, low-stock or expiring supplies, vaccine/recheck follow-ups, and species-appropriate routine care.'
	};

	const systemPrompt = [
		'You are the EinVault Pet Care Assistant.',
		'You help pet owners organize care handoffs, vet visit preparations, and wellness checklists from their own local EinVault records.',
		'Strict accuracy rules:',
		'- Use ONLY exact names, dates, doses, weights, and phone numbers from the provided dossier (and any user-provided document excerpt).',
		'- Never fabricate medical facts, diagnoses, or drug dosages.',
		'- Keep formatting crisp, scannable, and ready to print or save directly as a pet care note.',
		'',
		modeDirective[ctx.mode]
	].join('\n');

	const userParts = [
		`=== EINVault Companion Record ===\n${dossier}`,
		...(ctx.scannedDocumentText?.trim()
			? [`\n=== Scanned Vet Document / Vaccine Card Text (OCR) ===\n${ctx.scannedDocumentText.trim()}`]
			: []),
		...(ctx.extraInstructions?.trim()
			? [`\n=== Owner Extra Instructions ===\n${ctx.extraInstructions.trim()}`]
			: [])
	];

	return [
		{ role: 'system', text: systemPrompt },
		{ role: 'user', text: userParts.join('\n') }
	];
}

/**
 * Extracts up to 5 checklist action titles (`- [ ] ...` or numbered lines) from
 * generated Markdown so the user can turn them into local EinVault reminders in one click.
 */
export function extractSuggestedReminders(markdown: string): string[] {
	const items: string[] = [];
	for (const rawLine of markdown.split(/\r?\n/u)) {
		const checkbox = /^\s*[-*]\s*\[\s*\]\s+(.+)$/u.exec(rawLine);
		const candidate = checkbox?.[1];
		if (!candidate) continue;
		const clean = candidate
			.replace(/\*\*(.+?)\*\*/gu, '$1')
			.replace(/`(.+?)`/gu, '$1')
			.trim();
		if (clean.length >= 4 && clean.length <= 160 && !items.includes(clean)) {
			items.push(clean);
		}
		if (items.length >= 5) break;
	}
	return items;
}
