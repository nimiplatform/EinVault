<script lang="ts">
	import type { Locale } from '#lib/i18n/index.js';
	import { formatMoney, parseMoney } from '#lib/money.js';
	import { supplyStockLine, type SupplyKind } from '#lib/supplies.js';
	import { AlertTriangle, Minus, Package, Plus, RefreshCw, Trash2 } from '@lucide/svelte';
	import { computeSupplySummary } from '../storage';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
	}

	let { companion, locale }: Props = $props();

	const now = $derived(new Date());
	const supplies = $derived(
		vaultStore.data.supplies
			.filter((s) => s.companionIds.includes(companion.id))
			.map((raw) => ({
				raw,
				summary: computeSupplySummary(raw, vaultStore.data, now)
			}))
	);

	let showForm = $state(false);
	let supName = $state('');
	let supKind = $state<SupplyKind>('counted');
	let supUnit = $state('tablets');
	let supQty = $state('30');
	let supLowAt = $state('5');
	let supLastsDays = $state('30');
	let supExpires = $state('');
	let supCost = $state('');
	let supNotes = $state('');

	function submitSupply(e: SubmitEvent) {
		e.preventDefault();
		if (!supName.trim()) return;
		const parsedCost = parseMoney(supCost, vaultStore.data.settings.currency);
		vaultStore.addSupply({
			name: supName,
			kind: supKind,
			unit: supUnit,
			quantity: supKind === 'counted' ? Number.parseFloat(supQty) || 0 : null,
			lastsDays: supKind === 'duration' ? Number.parseInt(supLastsDays, 10) || 30 : null,
			stockedOn: null,
			stockedUnits: 1,
			expiresOn: supExpires || null,
			lowStockAt: supKind === 'counted' && supLowAt ? Number.parseFloat(supLowAt) : null,
			costMinor: typeof parsedCost === 'number' ? parsedCost : null,
			notes: supNotes,
			companionIds: [companion.id]
		});
		supName = '';
		supCost = '';
		supNotes = '';
		showForm = false;
	}
</script>

<div class="space-y-5 animate-fade-in" data-testid="einvault-supplies">
	<div class="flex items-center justify-between gap-2">
		<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
			<Package class="h-5 w-5 text-gold" /> Supplies & Stock Forecast
		</h3>
		<button
			type="button"
			onclick={() => (showForm = !showForm)}
			data-testid="toggle-supply-form-btn"
			class="inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110"
		>
			<Plus class="h-3.5 w-3.5" /> Add Supply
		</button>
	</div>

	{#if showForm}
		<form
			onsubmit={submitSupply}
			class="rounded-2xl border bg-card p-4 space-y-3"
			data-testid="supply-form"
		>
			<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
				<label class="text-xs space-y-1 sm:col-span-2">
					<span class="text-muted-foreground">Supply Name</span>
					<input
						type="text"
						required
						bind:value={supName}
						placeholder="e.g. Salmon Kibble 15 lb bag"
						data-testid="supply-name-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Tracking Mode</span>
					<select
						bind:value={supKind}
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					>
						<option value="counted">Counted (tablets / chews)</option>
						<option value="duration">Timed (bag lasts N days)</option>
					</select>
				</label>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
				{#if supKind === 'counted'}
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Quantity</span>
						<input
							type="number"
							step="0.5"
							min="0"
							bind:value={supQty}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Unit</span>
						<input
							type="text"
							bind:value={supUnit}
							placeholder="tablets"
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Low Stock At</span>
						<input
							type="number"
							min="0"
							bind:value={supLowAt}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
				{:else}
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">One Unit Lasts (days)</span>
						<input
							type="number"
							min="1"
							bind:value={supLastsDays}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1 sm:col-span-2">
						<span class="text-muted-foreground">Expires On (optional)</span>
						<input
							type="date"
							bind:value={supExpires}
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
				{/if}

				<label class="text-xs space-y-1">
					<span class="text-muted-foreground">Last Cost ({vaultStore.data.settings.currency})</span>
					<input
						type="text"
						bind:value={supCost}
						placeholder="49.99"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
					/>
				</label>
			</div>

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
					data-testid="supply-submit-btn"
					class="rounded-xl bg-brand-gradient px-4 py-2 text-xs font-medium text-white"
				>
					Save Supply
				</button>
			</div>
		</form>
	{/if}

	<div class="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="supplies-list">
		{#each supplies as { raw, summary } (raw.id)}
			<article class="rounded-2xl border bg-card p-4 flex flex-col justify-between gap-3">
				<div class="space-y-1.5">
					<div class="flex items-start justify-between gap-2">
						<div>
							<h4 class="font-display font-bold text-sm text-foreground">{summary.name}</h4>
							<p class="text-xs text-primary font-medium mt-0.5">
								{supplyStockLine(locale, summary)}
							</p>
						</div>
						<button
							type="button"
							onclick={() => vaultStore.deleteSupply(raw.id)}
							class="text-muted-foreground hover:text-coral p-1"
							aria-label="Delete supply"
						>
							<Trash2 class="h-3.5 w-3.5" />
						</button>
					</div>

					<div class="flex flex-wrap gap-1.5">
						{#if summary.runningLow}
							<span class="inline-flex items-center gap-1 rounded-full bg-coral/12 border border-coral/25 px-2 py-0.5 text-[11px] font-medium text-coral">
								<AlertTriangle class="h-3 w-3" /> Running low
							</span>
						{/if}
						{#if summary.expired}
							<span class="rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-medium text-destructive">
								Expired
							</span>
						{:else if summary.expiring}
							<span class="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-medium text-gold">
								Expiring soon
							</span>
						{/if}
						{#if raw.costMinor !== null}
							<span class="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-mono text-muted-foreground">
								{formatMoney(raw.costMinor, raw.currency || 'USD', locale)}
							</span>
						{/if}
					</div>

					{#if raw.notes}
						<p class="text-xs text-muted-foreground">{raw.notes}</p>
					{/if}
				</div>

				<div class="flex items-center justify-between border-t pt-2.5 text-xs">
					<span class="text-muted-foreground">
						{summary.runOutOn ? `Est. run-out: ${summary.runOutOn}` : 'Manual count'}
					</span>
					{#if raw.kind === 'counted'}
						<div class="flex items-center gap-1">
							<button
								type="button"
								onclick={() => vaultStore.adjustSupplyQuantity(raw.id, -1)}
								class="h-7 w-7 rounded-lg border bg-surface-2 flex items-center justify-center hover:bg-accent"
								aria-label="Use 1"
							>
								<Minus class="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								onclick={() => vaultStore.adjustSupplyQuantity(raw.id, 1)}
								class="h-7 w-7 rounded-lg border bg-surface-2 flex items-center justify-center hover:bg-accent"
								aria-label="Add 1"
							>
								<Plus class="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								onclick={() => vaultStore.adjustSupplyQuantity(raw.id, 30)}
								class="rounded-lg border bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20"
							>
								+30
							</button>
						</div>
					{:else}
						<button
							type="button"
							onclick={() => vaultStore.restockDurationSupply(raw.id)}
							class="inline-flex items-center gap-1 rounded-lg border bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/20"
						>
							<RefreshCw class="h-3 w-3" /> Opened Fresh Unit
						</button>
					{/if}
				</div>
			</article>
		{:else}
			<div class="md:col-span-2 rounded-2xl border bg-card p-8 text-center text-sm text-muted-foreground">
				No supplies linked to {companion.name} yet.
			</div>
		{/each}
	</div>
</div>
