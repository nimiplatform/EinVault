<script lang="ts">
	import type { WeightUnit } from '#lib/activityTypes.js';
	import { WEIGHT_UNITS } from '#lib/activityTypes.js';
	import type { HealthEventType } from '#lib/health.js';
	import type { Locale } from '#lib/i18n/index.js';
	import { formatMoney, parseMoney } from '#lib/money.js';
	import WeightChart from '#lib/components/WeightChart.svelte';
	import {
		AlertTriangle,
		CheckCircle2,
		FileImage,
		Loader2,
		Plus,
		Scale,
		Stethoscope,
		Syringe,
		Trash2
	} from '@lucide/svelte';
	import { extractVetDocumentWithOcr } from '../nimi-adapter';
	import { weightPointsForCompanion } from '../storage';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
	}

	let { companion, locale }: Props = $props();

	const weights = $derived(weightPointsForCompanion(companion.id, vaultStore.data));
	const weightEntries = $derived(
		vaultStore.data.weights
			.filter((w) => w.companionId === companion.id)
			.sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())
	);

	const healthEvents = $derived(
		vaultStore.data.healthEvents
			.filter((e) => e.companionId === companion.id)
			.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
	);

	// Weight form state
	let showWeightForm = $state(false);
	let weightValue = $state('');
	let weightUnit = $state<WeightUnit>('lbs');
	let weightNote = $state('');

	$effect(() => {
		weightUnit = companion.weightUnit;
	});

	function submitWeight(e: SubmitEvent) {
		e.preventDefault();
		const parsed = Number.parseFloat(weightValue);
		if (!Number.isFinite(parsed) || parsed <= 0) return;
		vaultStore.addWeight({
			companionId: companion.id,
			weight: Math.round(parsed * 10) / 10,
			unit: weightUnit,
			notes: weightNote
		});
		weightValue = '';
		weightNote = '';
		showWeightForm = false;
	}

	// Health event form state
	let showHealthForm = $state(false);
	let eventType = $state<HealthEventType>('vaccination');
	let eventTitle = $state('');
	let eventDate = $state(new Date().toISOString().slice(0, 10));
	let eventVet = $state('');
	let eventClinic = $state('');
	let eventCost = $state('');
	let eventNotes = $state('');
	let ocrBusy = $state(false);
	let ocrNotice = $state('');

	function openHealthForm() {
		eventVet = companion.vetName;
		eventClinic = companion.vetClinic;
		showHealthForm = true;
	}

	function submitHealthEvent(e: SubmitEvent) {
		e.preventDefault();
		if (!eventTitle.trim()) return;
		const parsedCost = parseMoney(eventCost, vaultStore.data.settings.currency);
		const costMinor = typeof parsedCost === 'number' ? parsedCost : null;
		vaultStore.addHealthEvent({
			companionId: companion.id,
			type: eventType,
			title: eventTitle,
			at: new Date(`${eventDate}T12:00:00`).toISOString(),
			vetName: eventVet,
			vetClinic: eventClinic,
			notes: eventNotes,
			costMinor
		});
		eventTitle = '';
		eventCost = '';
		eventNotes = '';
		ocrNotice = '';
		showHealthForm = false;
	}

	async function handleOcrUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		ocrBusy = true;
		ocrNotice = '';
		try {
			const res = await extractVetDocumentWithOcr(file);
			if (res.status === 'completed') {
				eventNotes = eventNotes ? `${eventNotes}\n\n${res.text}` : res.text;
				if (!eventTitle.trim()) {
					const firstLine = res.text.split(/\r?\n/u)[0]?.trim().slice(0, 80);
					if (firstLine) eventTitle = firstLine;
				}
				ocrNotice = 'Extracted text from vet document.';
			} else if (res.status === 'failed') {
				ocrNotice = res.message;
			}
		} finally {
			ocrBusy = false;
		}
	}

	const TYPE_META: Record<HealthEventType, { label: string; cls: string }> = {
		vaccination: { label: 'Vaccination', cls: 'bg-teal/12 text-teal border-teal/25' },
		vet_visit: { label: 'Vet Visit', cls: 'bg-primary/12 text-primary border-primary/25' },
		medication: { label: 'Medication', cls: 'bg-secondary text-foreground border-border' },
		procedure: { label: 'Procedure', cls: 'bg-gold/12 text-gold border-gold/25' },
		incident: { label: 'Incident', cls: 'bg-coral/12 text-coral border-coral/25' },
		other: { label: 'Other', cls: 'bg-muted text-muted-foreground border-border' }
	};
</script>

<div class="space-y-6 animate-fade-in" data-testid="einvault-health">
	<!-- Weight Section (reuses upstream WeightChart.svelte directly) -->
	<section class="space-y-3">
		<div class="flex items-center justify-between gap-2">
			<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
				<Scale class="h-5 w-5 text-primary" /> Weight History
			</h3>
			<button
				type="button"
				onclick={() => (showWeightForm = !showWeightForm)}
				data-testid="toggle-weight-form-btn"
				class="inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110 transition-all"
			>
				<Plus class="h-3.5 w-3.5" /> Record Weight
			</button>
		</div>

		{#if showWeightForm}
			<form
				onsubmit={submitWeight}
				class="rounded-2xl border bg-card p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
				data-testid="weight-form"
			>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Weight</span>
					<input
						type="number"
						step="0.1"
						min="0.1"
						required
						bind:value={weightValue}
						placeholder="27.2"
						data-testid="weight-value-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Unit</span>
					<select
						bind:value={weightUnit}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					>
						{#each WEIGHT_UNITS as u (u)}
							<option value={u}>{u}</option>
						{/each}
					</select>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Note (optional)</span>
					<input
						type="text"
						bind:value={weightNote}
						placeholder="Vet clinic scale"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<button
					type="submit"
					data-testid="weight-submit-btn"
					class="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:brightness-110"
				>
					Save Weight
				</button>
			</form>
		{/if}

		<WeightChart
			entries={weights}
			displayUnit={companion.weightUnit}
			onAddWeight={() => (showWeightForm = true)}
		/>

		{#if weightEntries.length > 0}
			<div class="rounded-2xl border bg-card divide-y">
				{#each weightEntries.slice(0, 5) as w (w.id)}
					<div class="px-4 py-2.5 flex items-center justify-between text-xs">
						<div class="flex items-center gap-3">
							<span class="font-mono font-semibold text-foreground">{w.weight} {w.unit}</span>
							<span class="text-muted-foreground">{new Date(w.recordedAt).toLocaleDateString(locale)}</span>
							{#if w.notes}
								<span class="text-muted-foreground hidden sm:inline">· {w.notes}</span>
							{/if}
						</div>
						<button
							type="button"
							onclick={() => vaultStore.deleteWeight(w.id)}
							class="text-muted-foreground hover:text-coral p-1"
							aria-label="Delete weight entry"
						>
							<Trash2 class="h-3.5 w-3.5" />
						</button>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<!-- Health Events, Vaccines & Incidents -->
	<section class="space-y-3">
		<div class="flex items-center justify-between gap-2">
			<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
				<Stethoscope class="h-5 w-5 text-teal" /> Vaccines, Visits & Incidents
			</h3>
			<button
				type="button"
				onclick={openHealthForm}
				data-testid="toggle-health-form-btn"
				class="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2 text-xs font-medium text-primary hover:bg-primary/15 transition-colors"
			>
				<Plus class="h-3.5 w-3.5" /> Log Health Event
			</button>
		</div>

		{#if showHealthForm}
			<form
				onsubmit={submitHealthEvent}
				class="rounded-2xl border bg-card p-4 space-y-3"
				data-testid="health-form"
			>
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Category</span>
						<select
							bind:value={eventType}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						>
							<option value="vaccination">Vaccination</option>
							<option value="vet_visit">Vet Visit</option>
							<option value="procedure">Procedure</option>
							<option value="incident">Symptom / Incident</option>
							<option value="other">Other</option>
						</select>
					</label>
					<label class="text-xs space-y-1 sm:col-span-2">
						<span class="text-muted-foreground">Title</span>
						<input
							type="text"
							required
							bind:value={eventTitle}
							placeholder="e.g. Rabies 3-Year Booster"
							data-testid="health-title-input"
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Date</span>
						<input
							type="date"
							required
							bind:value={eventDate}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Vet Name</span>
						<input
							type="text"
							bind:value={eventVet}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Clinic</span>
						<input
							type="text"
							bind:value={eventClinic}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Cost ({vaultStore.data.settings.currency})</span>
						<input
							type="text"
							bind:value={eventCost}
							placeholder="45.00"
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
				</div>

				<div class="space-y-1">
					<div class="flex items-center justify-between">
						<span class="text-xs text-muted-foreground">Notes / Lot # / Findings</span>
						<label
							class="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
						>
							{#if ocrBusy}
								<Loader2 class="h-3.5 w-3.5 animate-spin" /> Scanning...
							{:else}
								<FileImage class="h-3.5 w-3.5" /> Scan Vaccine Card / Invoice
							{/if}
							<input
								type="file"
								accept="image/png,image/jpeg,image/webp,image/gif"
								class="sr-only"
								onchange={handleOcrUpload}
								disabled={ocrBusy}
							/>
						</label>
					</div>
					<textarea
						rows="3"
						bind:value={eventNotes}
						placeholder="Vaccine lot number, exam notes, follow-up instructions..."
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					></textarea>
					{#if ocrNotice}
						<p class="text-xs text-muted-foreground">{ocrNotice}</p>
					{/if}
				</div>

				<div class="flex justify-end gap-2">
					<button
						type="button"
						onclick={() => (showHealthForm = false)}
						class="rounded-xl border px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
					>
						Cancel
					</button>
					<button
						type="submit"
						data-testid="health-submit-btn"
						class="rounded-xl bg-brand-gradient px-4 py-2 text-xs font-medium text-white"
					>
						Save Record
					</button>
				</div>
			</form>
		{/if}

		<div class="space-y-2.5" data-testid="health-events-list">
			{#each healthEvents as evt (evt.id)}
				{@const badge = TYPE_META[evt.type]}
				<article class="rounded-2xl border bg-card p-4 flex items-start justify-between gap-3">
					<div class="space-y-1.5 min-w-0 flex-1">
						<div class="flex flex-wrap items-center gap-2">
							<span class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium {badge.cls}">
								{#if evt.type === 'vaccination'}
									<Syringe class="h-3 w-3" />
								{:else if evt.type === 'incident'}
									<AlertTriangle class="h-3 w-3" />
								{/if}
								{badge.label}
							</span>
							{#if evt.type === 'incident'}
								<button
									type="button"
									onclick={() => vaultStore.toggleIncidentResolved(evt.id)}
									class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium {evt.resolved
										? 'bg-teal/12 text-teal border-teal/25'
										: 'bg-gold/12 text-gold border-gold/25'}"
								>
									<CheckCircle2 class="h-3 w-3" />
									{evt.resolved ? 'Resolved' : 'Open · Mark Resolved'}
								</button>
							{/if}
							<span class="text-xs font-mono text-muted-foreground">
								{new Date(evt.at).toLocaleDateString(locale)}
							</span>
							{#if evt.costMinor !== null}
								<span class="text-xs font-mono text-foreground">
									{formatMoney(evt.costMinor, evt.currency || 'USD', locale)}
								</span>
							{/if}
						</div>

						<h4 class="font-semibold text-sm text-foreground">{evt.title}</h4>
						{#if evt.vetName || evt.vetClinic}
							<p class="text-xs text-muted-foreground">
								{[evt.vetName, evt.vetClinic].filter(Boolean).join(' · ')}
							</p>
						{/if}
						{#if evt.notes}
							<p class="text-xs text-foreground/85 whitespace-pre-line leading-relaxed">{evt.notes}</p>
						{/if}
					</div>
					<button
						type="button"
						onclick={() => vaultStore.deleteHealthEvent(evt.id)}
						class="text-muted-foreground hover:text-coral p-1 shrink-0"
						aria-label="Delete health event"
					>
						<Trash2 class="h-4 w-4" />
					</button>
				</article>
			{:else}
				<div class="rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
					No health records yet for {companion.name}.
				</div>
			{/each}
		</div>
	</section>
</div>
