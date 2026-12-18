<script lang="ts">
	import { formatAge, formatFullAge } from '#lib/age.js';
	import { celebrationOn, celebrationParts } from '#lib/celebrations.js';
	import { formatDateOnly, localDateISO } from '#lib/date.js';
	import type { Locale } from '#lib/i18n/index.js';
	import { MOODS, type Mood } from '#lib/mood.js';
	import {
		MOOD_TONE,
		WEEK_START,
		buildMoodDays,
		formatDayLabel,
		toWeekColumns
	} from '#lib/moodTrend.js';
	import { reminderBuckets } from '#lib/reminderBuckets.js';
	import { SPECIES_ICON, SPECIES_QUICK_DEFAULTS, speciesIcon } from '#lib/species.js';
	import { convertWeight, percentChange } from '#lib/weightChart.js';
	import type { DailyEventType } from '#lib/activityTypes.js';
	import {
		Activity,
		AlertTriangle,
		Bell,
		Calendar,
		CheckCircle2,
		HeartPulse,
		Phone,
		Pill,
		Scale,
		Sparkles,
		Stethoscope
	} from '@lucide/svelte';
	import {
		computeCompanionCareStatus,
		computeMedicationSummary,
		computeSupplySummary,
		weightPointsForCompanion
	} from '../storage';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
		onOpenTab: (tab: 'overview' | 'health' | 'medications' | 'supplies' | 'reminders' | 'sheet') => void;
		onOpenAi: (mode: 'sitter-handoff' | 'vet-prep' | 'wellness-checklist') => void;
		onEditPet: () => void;
	}

	let { companion, locale, onOpenTab, onOpenAi, onEditPet }: Props = $props();

	const now = $derived(new Date());
	const today = $derived(localDateISO(now));

	const ageLabel = $derived(
		formatAge(companion.dob, locale, { today, approximate: companion.dobApproximate }) ?? '—'
	);
	const fullAge = $derived(formatFullAge(companion.dob, locale, { today }));

	const celebration = $derived(
		celebrationOn(
			{
				dob: companion.dob,
				dobApproximate: companion.dobApproximate,
				homecomingDate: companion.homecomingDate,
				isActive: companion.isActive
			},
			today
		)
	);
	const celebParts = $derived(
		celebration ? celebrationParts(locale, companion.name, celebration) : []
	);

	const status = $derived(computeCompanionCareStatus(companion.id, vaultStore.data, now));

	const weights = $derived(weightPointsForCompanion(companion.id, vaultStore.data));
	const normalizedWeights = $derived(
		weights.map((p) => ({
			...p,
			weight: Math.round(convertWeight(p.weight, p.unit, companion.weightUnit) * 10) / 10,
			unit: companion.weightUnit
		}))
	);
	const latestWeight = $derived(normalizedWeights.at(-1) ?? null);
	const weightPct = $derived(percentChange(normalizedWeights));

	const activeMeds = $derived(
		vaultStore.data.medications
			.filter((m) => m.companionId === companion.id)
			.map((m) => computeMedicationSummary(m, vaultStore.data, now))
			.filter((m) => m.active)
	);

	const lowSupplies = $derived(
		vaultStore.data.supplies
			.filter((s) => s.companionIds.includes(companion.id))
			.map((s) => computeSupplySummary(s, vaultStore.data, now))
			.filter((s) => s.runningLow || s.expiring)
	);

	const openReminders = $derived(
		vaultStore.data.reminders
			.filter((r) => r.companionId === companion.id && !r.completedAt)
			.map((r) => ({ id: r.id, dueAt: new Date(r.dueAt), item: r }))
	);
	const buckets = $derived(reminderBuckets(openReminders, now));

	const moodHistory = $derived(
		vaultStore.data.moods
			.filter((m) => m.companionId === companion.id)
			.map((m) => ({ date: m.date, mood: m.mood }))
	);
	const moodDays = $derived(buildMoodDays(moodHistory, today, 28));
	const moodCols = $derived(toWeekColumns(moodDays, WEEK_START[locale] ?? 0));
	const todayMood = $derived(
		vaultStore.data.moods.find((m) => m.companionId === companion.id && m.date === today)?.mood ??
			null
	);

	const quickActivities = $derived(SPECIES_QUICK_DEFAULTS[companion.species]);
	const recentActivities = $derived(
		vaultStore.data.activities
			.filter((a) => a.companionId === companion.id)
			.slice(0, 5)
	);

	const ACTIVITY_BASE_ICONS: Record<DailyEventType, string> = {
		walk: '🦮',
		meal: '🍽️',
		bathroom: '🌿',
		litter: '🧹',
		treat: '🦴',
		play: '🎾',
		grooming: '✂️',
		other: '📝'
	};

	const MOOD_EMOJI: Record<Mood, string> = {
		great: '😄',
		good: '🙂',
		meh: '😐',
		off: '😕',
		sick: '🤒'
	};

	function activityIcon(type: DailyEventType): string {
		return speciesIcon(companion.species, type) ?? ACTIVITY_BASE_ICONS[type];
	}

	function quickLog(type: DailyEventType) {
		vaultStore.logActivity(companion.id, type, type === 'walk' ? 20 : null, '');
	}

	const statusBadge = $derived(
		status === 'needs-attention'
			? { label: 'Needs attention', cls: 'bg-coral/15 text-coral border-coral/30' }
			: status === 'due-today'
				? { label: 'Due today', cls: 'bg-gold/15 text-gold border-gold/30' }
				: { label: 'Up to date', cls: 'bg-teal/15 text-teal border-teal/30' }
	);
</script>

<div class="space-y-6 animate-fade-in" data-testid="einvault-overview">
	{#if celebParts.length > 0}
		<div class="rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 flex items-center gap-3">
			<span class="text-xl">{celebParts[0].icon}</span>
			<div class="text-sm font-medium text-foreground">
				{celebParts.map((p) => p.text).join(' · ')}
			</div>
		</div>
	{/if}

	<!-- Passport Hero Card -->
	<section class="rounded-2xl border bg-card p-5 shadow-xs">
		<div class="flex flex-col sm:flex-row sm:items-start gap-5">
			<div class="relative shrink-0">
				{#if companion.avatarUrl}
					<img
						src={companion.avatarUrl}
						alt={companion.name}
						class="h-24 w-24 rounded-2xl object-cover ring-2 ring-primary/20 shadow-sm"
					/>
				{:else}
					<div
						class="h-24 w-24 rounded-2xl bg-brand-gradient flex items-center justify-center text-4xl text-white shadow-sm"
					>
						{SPECIES_ICON[companion.species]}
					</div>
				{/if}
			</div>

			<div class="flex-1 min-w-0">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2.5">
						<h2 class="font-display text-2xl font-bold text-foreground" data-testid="active-pet-name">
							{companion.name}
						</h2>
						<span
							class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium {statusBadge.cls}"
							data-testid="pet-care-status"
						>
							{#if status === 'needs-attention'}
								<AlertTriangle class="h-3 w-3" />
							{:else}
								<CheckCircle2 class="h-3 w-3" />
							{/if}
							{statusBadge.label}
						</span>
					</div>
					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={onEditPet}
							class="rounded-xl border border-border bg-secondary/70 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
							data-testid="edit-pet-btn"
						>
							Edit Profile
						</button>
					</div>
				</div>

				<p class="mt-1 text-sm text-muted-foreground">
					{SPECIES_ICON[companion.species]}
					{companion.breed || companion.species}
					· {ageLabel}
					{#if companion.microchip}
						· <span class="font-mono text-xs">Chip {companion.microchip}</span>
					{/if}
				</p>

				{#if companion.bio}
					<p class="mt-2.5 text-sm text-foreground/90 leading-relaxed max-w-2xl">
						{companion.bio}
					</p>
				{/if}

				<div class="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
					<div class="rounded-xl bg-surface-2 border px-3 py-2">
						<p class="text-muted-foreground flex items-center gap-1.5">
							<Stethoscope class="h-3.5 w-3.5 text-primary" /> Veterinarian
						</p>
						<p class="mt-0.5 font-medium text-foreground truncate">
							{companion.vetName || 'Not set'}{companion.vetClinic ? ` · ${companion.vetClinic}` : ''}
						</p>
						{#if companion.vetPhone}
							<p class="font-mono text-muted-foreground">{companion.vetPhone}</p>
						{/if}
					</div>

					<div class="rounded-xl bg-surface-2 border px-3 py-2">
						<p class="text-muted-foreground flex items-center gap-1.5">
							<Phone class="h-3.5 w-3.5 text-coral" /> Emergency Contact
						</p>
						<p class="mt-0.5 font-medium text-foreground truncate">
							{companion.emergencyContactName || 'Not set'}
						</p>
						{#if companion.emergencyContactPhone}
							<p class="font-mono text-muted-foreground">{companion.emergencyContactPhone}</p>
						{/if}
					</div>

					<div class="rounded-xl bg-surface-2 border px-3 py-2">
						<p class="text-muted-foreground flex items-center gap-1.5">
							<Calendar class="h-3.5 w-3.5 text-teal" /> Birth & Homecoming
						</p>
						<p class="mt-0.5 font-medium text-foreground">
							{companion.dob ? formatDateOnly(companion.dob, locale) ?? companion.dob : 'Unknown DOB'}
						</p>
						{#if fullAge}
							<p class="text-muted-foreground truncate">{fullAge}</p>
						{/if}
					</div>
				</div>
			</div>
		</div>
	</section>

	<!-- Metric Cards -->
	<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
		<button
			type="button"
			onclick={() => onOpenTab('health')}
			class="text-left rounded-2xl border bg-card p-4 hover:border-primary/40 transition-colors"
		>
			<div class="flex items-center justify-between text-xs text-muted-foreground">
				<span>Latest Weight</span>
				<Scale class="h-4 w-4 text-primary" />
			</div>
			<p class="mt-2 font-display text-2xl font-bold text-foreground">
				{#if latestWeight}
					{latestWeight.weight} <span class="text-sm font-normal text-muted-foreground">{latestWeight.unit}</span>
				{:else}
					—
				{/if}
			</p>
			<p class="mt-0.5 text-xs {weightPct !== null && weightPct < 0 ? 'text-teal' : 'text-muted-foreground'}">
				{#if weightPct !== null}
					{weightPct >= 0 ? '+' : ''}{weightPct.toFixed(1)}% trend
				{:else}
					Add weights to chart
				{/if}
			</p>
		</button>

		<button
			type="button"
			onclick={() => onOpenTab('medications')}
			class="text-left rounded-2xl border bg-card p-4 hover:border-primary/40 transition-colors"
		>
			<div class="flex items-center justify-between text-xs text-muted-foreground">
				<span>Active Meds</span>
				<Pill class="h-4 w-4 text-teal" />
			</div>
			<p class="mt-2 font-display text-2xl font-bold text-foreground">{activeMeds.length}</p>
			<p class="mt-0.5 text-xs text-muted-foreground truncate">
				{activeMeds[0]?.name ?? 'No active prescriptions'}
			</p>
		</button>

		<button
			type="button"
			onclick={() => onOpenTab('reminders')}
			class="text-left rounded-2xl border bg-card p-4 hover:border-primary/40 transition-colors"
		>
			<div class="flex items-center justify-between text-xs text-muted-foreground">
				<span>Open Reminders</span>
				<Bell class="h-4 w-4 text-coral" />
			</div>
			<p class="mt-2 font-display text-2xl font-bold text-foreground">
				{buckets.overdue.length + buckets.today.length + buckets.upcoming.length}
			</p>
			<p class="mt-0.5 text-xs {buckets.overdue.length > 0 ? 'text-coral font-medium' : 'text-muted-foreground'}">
				{#if buckets.overdue.length > 0}
					{buckets.overdue.length} overdue · {buckets.today.length} today
				{:else if buckets.today.length > 0}
					{buckets.today.length} due today
				{:else}
					All caught up
				{/if}
			</p>
		</button>

		<button
			type="button"
			onclick={() => onOpenTab('supplies')}
			class="text-left rounded-2xl border bg-card p-4 hover:border-primary/40 transition-colors"
		>
			<div class="flex items-center justify-between text-xs text-muted-foreground">
				<span>Supply Alerts</span>
				<HeartPulse class="h-4 w-4 text-gold" />
			</div>
			<p class="mt-2 font-display text-2xl font-bold text-foreground">{lowSupplies.length}</p>
			<p class="mt-0.5 text-xs text-muted-foreground truncate">
				{lowSupplies[0]?.name ?? 'Stock looks healthy'}
			</p>
		</button>
	</div>

	<!-- Two-Column Row: Quick Activity + Mood Heatmap & Care Routine -->
	<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
		<!-- Quick Activity Logger & Today's Mood -->
		<section class="rounded-2xl border bg-card p-5 space-y-4">
			<div class="flex items-center justify-between">
				<h3 class="font-display text-base font-semibold text-foreground flex items-center gap-2">
					<Activity class="h-4 w-4 text-primary" /> Daily Care Quick Log
				</h3>
				<span class="text-xs text-muted-foreground">{today}</span>
			</div>

			<div class="flex flex-wrap gap-2">
				{#each quickActivities as actType (actType)}
					<button
						type="button"
						onclick={() => quickLog(actType)}
						data-testid="quick-log-{actType}"
						class="inline-flex items-center gap-1.5 rounded-xl border bg-surface-2 px-3 py-2 text-xs font-medium text-foreground hover:border-primary/40 hover:bg-primary/8 transition-colors"
					>
						<span>{activityIcon(actType)}</span>
						<span class="capitalize">+ {actType}</span>
					</button>
				{/each}
			</div>

			<div class="border-t pt-3">
				<p class="text-xs font-medium text-muted-foreground mb-2">Today's Mood</p>
				<div class="flex flex-wrap gap-1.5">
					{#each MOODS as m (m)}
						<button
							type="button"
							onclick={() => vaultStore.setMoodForDay(companion.id, today, m)}
							data-testid="mood-btn-{m}"
							class="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium capitalize transition-colors {todayMood === m
								? 'border-primary bg-primary/15 text-primary'
								: 'bg-surface-2 text-muted-foreground hover:text-foreground'}"
						>
							<span>{MOOD_EMOJI[m]}</span>
							<span>{m}</span>
						</button>
					{/each}
				</div>
			</div>

			{#if recentActivities.length > 0}
				<div class="border-t pt-3 space-y-1.5">
					<p class="text-xs font-medium text-muted-foreground">Recent Activity</p>
					{#each recentActivities as act (act.id)}
						<div class="flex items-center justify-between text-xs py-1">
							<span class="flex items-center gap-2 text-foreground">
								<span>{activityIcon(act.type)}</span>
								<span class="capitalize font-medium">{act.type}</span>
								{#if act.note}
									<span class="text-muted-foreground truncate max-w-[200px]">· {act.note}</span>
								{/if}
							</span>
							<span class="font-mono text-[11px] text-muted-foreground">
								{new Date(act.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
							</span>
						</div>
					{/each}
				</div>
			{/if}
		</section>

		<!-- 28-Day Mood Trend & Routine Summary -->
		<section class="rounded-2xl border bg-card p-5 space-y-4">
			<div class="flex items-center justify-between">
				<h3 class="font-display text-base font-semibold text-foreground">28-Day Mood Trend</h3>
				<div class="flex items-center gap-1.5 text-[11px] text-muted-foreground">
					<span class="inline-block h-2.5 w-2.5 rounded-xs bg-teal"></span> Great
					<span class="inline-block h-2.5 w-2.5 rounded-xs bg-gold ml-1"></span> Off
					<span class="inline-block h-2.5 w-2.5 rounded-xs bg-coral ml-1"></span> Sick
				</div>
			</div>

			<div class="flex gap-1.5 overflow-x-auto pb-1">
				{#each moodCols as col, colIdx (colIdx)}
					<div class="flex flex-col gap-1.5">
						{#each col as cell, rowIdx (rowIdx)}
							{#if cell}
								<div
									title={`${formatDayLabel(cell.date, locale)}: ${cell.mood ?? 'no log'}`}
									class="h-4 w-4 rounded-xs {cell.mood ? MOOD_TONE[cell.mood] : 'bg-muted'}"
								></div>
							{:else}
								<div class="h-4 w-4"></div>
							{/if}
						{/each}
					</div>
				{/each}
			</div>

			<div class="border-t pt-3 space-y-2 text-xs">
				<div>
					<p class="font-medium text-muted-foreground">Feeding Schedule</p>
					<p class="mt-0.5 text-foreground">{companion.feedingSchedule || 'Not configured yet'}</p>
				</div>
				<div>
					<p class="font-medium text-muted-foreground">Walk / Activity Routine</p>
					<p class="mt-0.5 text-foreground">{companion.walkSchedule || 'Not configured yet'}</p>
				</div>
			</div>

			<div class="border-t pt-3 flex flex-wrap gap-2">
				<button
					type="button"
					onclick={() => onOpenAi('sitter-handoff')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/8 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/15 transition-colors"
				>
					<Sparkles class="h-3.5 w-3.5" /> Draft Sitter Card
				</button>
				<button
					type="button"
					onclick={() => onOpenAi('vet-prep')}
					class="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
				>
					<Stethoscope class="h-3.5 w-3.5" /> Vet Visit Prep
				</button>
			</div>
		</section>
	</div>
</div>
