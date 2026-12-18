<script lang="ts">
	import { localDateISO } from '#lib/date.js';
	import type { Locale } from '#lib/i18n/index.js';
	import { formatMedicationSchedule } from '#lib/medications.js';
	import { Check, Pill, Plus, Trash2 } from '@lucide/svelte';
	import { computeMedicationSummary, isMedicationCoveredNow } from '../storage';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
	}

	let { companion, locale }: Props = $props();

	const now = $derived(new Date());
	const meds = $derived(
		vaultStore.data.medications
			.filter((m) => m.companionId === companion.id)
			.map((raw) => ({
				raw,
				summary: computeMedicationSummary(raw, vaultStore.data, now),
				covered: isMedicationCoveredNow(raw, vaultStore.data, now)
			}))
			.sort((a, b) => Number(b.summary.active) - Number(a.summary.active))
	);

	const countedSupplies = $derived(
		vaultStore.data.supplies.filter(
			(s) => s.kind === 'counted' && s.companionIds.includes(companion.id)
		)
	);

	let showForm = $state(false);
	let medName = $state('');
	let medDose = $state('');
	let medInstructions = $state('');
	let medFrequency = $state<'daily' | 'weekly' | 'monthly' | 'as-needed'>('daily');
	let medTime = $state('08:00');
	let medEndDate = $state('');
	let medSupplyId = $state('');
	let medDoseUnits = $state('1');

	function submitMed(e: SubmitEvent) {
		e.preventDefault();
		if (!medName.trim()) return;
		vaultStore.addMedication({
			companionId: companion.id,
			name: medName,
			dose: medDose,
			instructions: medInstructions,
			startedOn: localDateISO(new Date()),
			endedOn: medEndDate || null,
			supplyId: medSupplyId || null,
			doseUnits: Number.parseFloat(medDoseUnits) || 1,
			frequency: medFrequency,
			timeOfDay: medTime
		});
		medName = '';
		medDose = '';
		medInstructions = '';
		medEndDate = '';
		medSupplyId = '';
		showForm = false;
	}
</script>

<div class="space-y-5 animate-fade-in" data-testid="einvault-medications">
	<div class="flex items-center justify-between gap-2">
		<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
			<Pill class="h-5 w-5 text-teal" /> Medications & Dosing
		</h3>
		<button
			type="button"
			onclick={() => (showForm = !showForm)}
			data-testid="toggle-med-form-btn"
			class="inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110"
		>
			<Plus class="h-3.5 w-3.5" /> Add Medication
		</button>
	</div>

	{#if showForm}
		<form
			onsubmit={submitMed}
			class="rounded-2xl border bg-card p-4 space-y-3"
			data-testid="med-form"
		>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Medication Name</span>
					<input
						type="text"
						required
						bind:value={medName}
						placeholder="e.g. Apoquel 5.4mg"
						data-testid="med-name-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Dose</span>
					<input
						type="text"
						bind:value={medDose}
						placeholder="1 tablet"
						data-testid="med-dose-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Schedule</span>
					<select
						bind:value={medFrequency}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					>
						<option value="daily">Daily</option>
						<option value="weekly">Weekly</option>
						<option value="monthly">Monthly</option>
						<option value="as-needed">As needed</option>
					</select>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Time</span>
					<input
						type="time"
						bind:value={medTime}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">End Date (optional)</span>
					<input
						type="date"
						bind:value={medEndDate}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Linked Supply</span>
					<select
						bind:value={medSupplyId}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					>
						<option value="">None</option>
						{#each countedSupplies as s (s.id)}
							<option value={s.id}>{s.name} ({s.quantity ?? 0} {s.unit})</option>
						{/each}
					</select>
				</label>
			</div>

			<label class="text-xs space-y-1 block">
				<span class="text-muted-foreground">Instructions</span>
				<textarea
					rows="2"
					bind:value={medInstructions}
					placeholder="Give with morning meal..."
					class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
				></textarea>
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
					data-testid="med-submit-btn"
					class="rounded-xl bg-brand-gradient px-4 py-2 text-xs font-medium text-white"
				>
					Save Medication
				</button>
			</div>
		</form>
	{/if}

	<div class="space-y-3" data-testid="medications-list">
		{#each meds as { raw, summary, covered } (raw.id)}
			{@const schedText = formatMedicationSchedule(summary.schedule, locale)}
			<article class="rounded-2xl border bg-card p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
				<div class="space-y-1.5 flex-1 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h4 class="font-display font-bold text-base text-foreground">{summary.name}</h4>
						{#if summary.dose}
							<span class="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-foreground">
								{summary.dose}
							</span>
						{/if}
						<span
							class="rounded-full border px-2 py-0.5 text-[11px] font-medium {summary.active
								? 'bg-teal/12 text-teal border-teal/25'
								: 'bg-muted text-muted-foreground border-border'}"
						>
							{summary.active ? 'Active' : 'Ended'}
						</span>
					</div>

					{#if schedText}
						<p class="text-xs text-primary font-medium">{schedText}</p>
					{/if}
					{#if summary.instructions}
						<p class="text-xs text-foreground/85">{summary.instructions}</p>
					{/if}

					<div class="flex flex-wrap gap-3 pt-1 text-[11px] text-muted-foreground">
						<span>
							Last given:
							{summary.lastGiven
								? summary.lastGiven.at.toLocaleString(locale, {
										month: 'short',
										day: 'numeric',
										hour: '2-digit',
										minute: '2-digit'
									})
								: 'Not logged yet'}
						</span>
						{#if summary.supply}
							<span>
								Stock: <strong class="text-foreground">{summary.supply.quantity} {summary.supply.unit ?? ''}</strong>
							</span>
						{/if}
						<span>Total logged doses: {raw.doses.length}</span>
					</div>
				</div>

				<div class="flex items-center gap-2 shrink-0">
					{#if summary.active}
						<button
							type="button"
							onclick={() => vaultStore.markMedicationGiven(raw.id)}
							data-testid="med-given-{raw.id}"
							class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors {covered
								? 'border bg-teal/10 text-teal hover:bg-teal/20'
								: 'bg-brand-gradient text-white shadow-xs hover:brightness-110'}"
						>
							<Check class="h-3.5 w-3.5" />
							{covered ? 'Given Today (+1)' : 'Mark Given'}
						</button>
					{/if}
					<button
						type="button"
						onclick={() => vaultStore.deleteMedication(raw.id)}
						class="text-muted-foreground hover:text-coral p-1.5"
						aria-label="Delete medication"
					>
						<Trash2 class="h-4 w-4" />
					</button>
				</div>
			</article>
		{:else}
			<div class="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
				No medications recorded for {companion.name}.
			</div>
		{/each}
	</div>
</div>
