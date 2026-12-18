<script lang="ts">
	import type { ReminderType } from '#lib/health.js';
	import type { Locale } from '#lib/i18n/index.js';
	import { reminderBuckets } from '#lib/reminderBuckets.js';
	import { formatRecurrence, type RecurrenceUnit } from '#lib/reminderRecurrence.js';
	import { Bell, Check, Clock, Plus, Repeat, Trash2 } from '@lucide/svelte';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion, LocalReminder } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
	}

	let { companion, locale }: Props = $props();

	const now = $derived(new Date());
	const activeReminders = $derived(
		vaultStore.data.reminders
			.filter((r) => r.companionId === companion.id && !r.completedAt)
			.map((r) => ({ id: r.id, dueAt: new Date(r.dueAt), item: r }))
	);
	const completedReminders = $derived(
		vaultStore.data.reminders
			.filter((r) => r.companionId === companion.id && r.completedAt)
			.sort(
				(a, b) =>
					new Date(b.completedAt!).getTime() - new Date(a.completedAt!).getTime()
			)
			.slice(0, 8)
	);
	const buckets = $derived(reminderBuckets(activeReminders, now));

	let showForm = $state(false);
	let remTitle = $state('');
	let remType = $state<ReminderType>('vet');
	let remDue = $state(new Date(Date.now() + 86_400_000).toISOString().slice(0, 16));
	let remDesc = $state('');
	let remRecurring = $state(false);
	let remUnit = $state<RecurrenceUnit>('week');
	let remInterval = $state('1');

	function submitReminder(e: SubmitEvent) {
		e.preventDefault();
		if (!remTitle.trim()) return;
		vaultStore.addReminder({
			companionId: companion.id,
			type: remType,
			title: remTitle,
			description: remDesc,
			dueAt: new Date(remDue).toISOString(),
			isRecurring: remRecurring,
			recurrenceUnit: remRecurring ? remUnit : null,
			recurrenceInterval: remRecurring ? Math.max(1, Number.parseInt(remInterval, 10) || 1) : null,
			recurrenceAnchor: remRecurring ? 'interval' : null,
			recurrenceAnchorValue: null
		});
		remTitle = '';
		remDesc = '';
		remRecurring = false;
		showForm = false;
	}

	function formatDue(rem: LocalReminder): string {
		return new Date(rem.dueAt).toLocaleString(locale, {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}
</script>

<div class="space-y-6 animate-fade-in" data-testid="einvault-reminders">
	<div class="flex items-center justify-between gap-2">
		<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
			<Bell class="h-5 w-5 text-coral" /> Care Reminders
		</h3>
		<button
			type="button"
			onclick={() => (showForm = !showForm)}
			data-testid="toggle-reminder-form-btn"
			class="inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110"
		>
			<Plus class="h-3.5 w-3.5" /> Add Reminder
		</button>
	</div>

	{#if showForm}
		<form
			onsubmit={submitReminder}
			class="rounded-2xl border bg-card p-4 space-y-3"
			data-testid="reminder-form"
		>
			<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
				<label class="text-xs space-y-1 sm:col-span-2">
					<span class="text-muted-foreground">Reminder Title</span>
					<input
						type="text"
						required
						bind:value={remTitle}
						placeholder="e.g. Annual Rabies Booster"
						data-testid="reminder-title-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Category</span>
					<select
						bind:value={remType}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					>
						<option value="vet">Vet Visit</option>
						<option value="vaccination">Vaccination</option>
						<option value="medication">Medication</option>
						<option value="grooming">Grooming</option>
						<option value="other">Other</option>
					</select>
				</label>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Due Date & Time</span>
					<input
						type="datetime-local"
						required
						bind:value={remDue}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="inline-flex items-center gap-2 text-xs text-foreground py-2 cursor-pointer">
					<input type="checkbox" bind:checked={remRecurring} class="rounded" />
					<span>Repeat automatically</span>
				</label>
				{#if remRecurring}
					<div class="flex gap-2">
						<input
							type="number"
							min="1"
							max="60"
							bind:value={remInterval}
							class="w-20 rounded-xl border border-input bg-background px-2.5 py-2 text-sm text-foreground"
						/>
						<select
							bind:value={remUnit}
							class="flex-1 rounded-xl border border-input bg-background px-2.5 py-2 text-sm text-foreground"
						>
							<option value="day">day(s)</option>
							<option value="week">week(s)</option>
							<option value="month">month(s)</option>
							<option value="year">year(s)</option>
						</select>
					</div>
				{/if}
			</div>

			<label class="text-xs space-y-1 block">
				<span class="text-muted-foreground">Notes (optional)</span>
				<input
					type="text"
					bind:value={remDesc}
					placeholder="Clinic instructions or dose note..."
					class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
				/>
			</label>

			<div class="flex justify-end gap-2">
				<button
					type="button"
					onclick={() => (showForm = false)}
					class="rounded-xl border px-3.5 py-2 text-xs font-medium text-muted-foreground"
				>
					Cancel
				</button>
				<button
					type="submit"
					data-testid="reminder-submit-btn"
					class="rounded-xl bg-brand-gradient px-4 py-2 text-xs font-medium text-white"
				>
					Save Reminder
				</button>
			</div>
		</form>
	{/if}

	{#snippet reminderRow(rem: LocalReminder, tone: 'overdue' | 'today' | 'upcoming')}
		{@const recText = formatRecurrence(rem, locale, 'short')}
		<div class="rounded-2xl border bg-card p-3.5 flex items-center justify-between gap-3">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2">
					<span class="font-medium text-sm text-foreground">{rem.title}</span>
					<span class="rounded-full bg-secondary px-2 py-0.5 text-[11px] capitalize text-muted-foreground">
						{rem.type}
					</span>
					{#if recText}
						<span class="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
							<Repeat class="h-3 w-3" /> {recText}
						</span>
					{/if}
				</div>
				<p
					class="mt-1 text-xs flex items-center gap-1.5 {tone === 'overdue'
						? 'text-coral font-medium'
						: tone === 'today'
							? 'text-gold font-medium'
							: 'text-muted-foreground'}"
				>
					<Clock class="h-3 w-3" /> {formatDue(rem)}
					{#if rem.description}
						<span class="text-muted-foreground font-normal truncate">· {rem.description}</span>
					{/if}
				</p>
			</div>
			<div class="flex items-center gap-1.5 shrink-0">
				<button
					type="button"
					onclick={() => vaultStore.completeReminder(rem.id)}
					data-testid="reminder-done-{rem.id}"
					class="inline-flex items-center gap-1 rounded-xl border border-teal/30 bg-teal/10 px-3 py-1.5 text-xs font-medium text-teal hover:bg-teal/20 transition-colors"
				>
					<Check class="h-3.5 w-3.5" /> Done
				</button>
				<button
					type="button"
					onclick={() => vaultStore.deleteReminder(rem.id)}
					class="text-muted-foreground hover:text-coral p-1.5"
					aria-label="Delete reminder"
				>
					<Trash2 class="h-3.5 w-3.5" />
				</button>
			</div>
		</div>
	{/snippet}

	{#if buckets.overdue.length > 0}
		<section class="space-y-2">
			<h4 class="text-xs font-semibold uppercase tracking-wide text-coral">
				Overdue ({buckets.overdue.length})
			</h4>
			{#each buckets.overdue as b (b.id)}
				{@render reminderRow(b.item, 'overdue')}
			{/each}
		</section>
	{/if}

	{#if buckets.today.length > 0}
		<section class="space-y-2">
			<h4 class="text-xs font-semibold uppercase tracking-wide text-gold">
				Due Today ({buckets.today.length})
			</h4>
			{#each buckets.today as b (b.id)}
				{@render reminderRow(b.item, 'today')}
			{/each}
		</section>
	{/if}

	{#if buckets.upcoming.length > 0}
		<section class="space-y-2">
			<h4 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
				Upcoming ({buckets.upcoming.length})
			</h4>
			{#each buckets.upcoming as b (b.id)}
				{@render reminderRow(b.item, 'upcoming')}
			{/each}
		</section>
	{/if}

	{#if activeReminders.length === 0}
		<div class="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
			No open reminders for {companion.name}.
		</div>
	{/if}

	{#if completedReminders.length > 0}
		<section class="space-y-2 pt-2 border-t">
			<h4 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
				Recently Completed
			</h4>
			<div class="space-y-1.5">
				{#each completedReminders as rem (rem.id)}
					<div class="rounded-xl border bg-surface-2 px-3.5 py-2 flex items-center justify-between text-xs text-muted-foreground">
						<span class="line-through">{rem.title}</span>
						<span class="font-mono text-[11px]">
							{new Date(rem.completedAt!).toLocaleDateString(locale)}
						</span>
					</div>
				{/each}
			</div>
		</section>
	{/if}
</div>
