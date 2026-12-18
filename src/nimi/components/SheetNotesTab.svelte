<script lang="ts">
	import { formatAge } from '#lib/age.js';
	import type { SheetSection } from '#lib/caretakerSheet.js';
	import { localDateISO } from '#lib/date.js';
	import type { Locale } from '#lib/i18n/index.js';
	import { renderMarkdown } from '#lib/markdown.js';
	import { formatMedicationSchedule } from '#lib/medications.js';
	import { SPECIES_ICON } from '#lib/species.js';
	import {
		ClipboardList,
		Pin,
		Plus,
		Printer,
		Share2,
		Sparkles,
		Trash2
	} from '@lucide/svelte';
	import { buildLocalCaretakerSheet } from '../storage';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		companion: LocalCompanion;
		locale: Locale;
		onOpenAiSitter: () => void;
	}

	let { companion, locale, onOpenAiSitter }: Props = $props();

	const now = $derived(new Date());
	const today = $derived(localDateISO(now));
	const sheet = $derived(buildLocalCaretakerSheet(companion, vaultStore.data, now));

	const notes = $derived(
		vaultStore.data.notes
			.filter((n) => n.companionId === companion.id)
			.sort((a, b) => Number(b.pinned) - Number(a.pinned))
	);

	let includedSections = $state<Record<SheetSection, boolean>>({
		header: true,
		contacts: true,
		household: true,
		routine: true,
		notes: true,
		incidents: true
	});

	let showNoteForm = $state(false);
	let noteTitle = $state('');
	let noteBody = $state('');
	let noteTags = $state('sitter');
	let noteShared = $state(true);
	let notePinned = $state(false);

	function submitNote(e: SubmitEvent) {
		e.preventDefault();
		if (!noteTitle.trim() || !noteBody.trim()) return;
		vaultStore.addNote({
			companionId: companion.id,
			title: noteTitle,
			body: noteBody,
			pinned: notePinned,
			sharedWithCaretakers: noteShared,
			tags: noteTags.split(',')
		});
		noteTitle = '';
		noteBody = '';
		showNoteForm = false;
	}
</script>

<div class="space-y-6 animate-fade-in" data-testid="einvault-sheet">
	<!-- Printable Caretaker Handoff Card -->
	<section class="space-y-3">
		<div class="flex flex-wrap items-center justify-between gap-2 print:hidden">
			<h3 class="font-display text-lg font-bold text-foreground flex items-center gap-2">
				<ClipboardList class="h-5 w-5 text-primary" /> Printable Sitter Handoff Sheet
			</h3>
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={onOpenAiSitter}
					class="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-medium text-primary hover:bg-primary/15 transition-colors"
				>
					<Sparkles class="h-3.5 w-3.5" /> Draft Handoff with AI
				</button>
				<button
					type="button"
					onclick={() => window.print()}
					data-testid="print-sheet-btn"
					class="inline-flex items-center gap-1.5 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110"
				>
					<Printer class="h-3.5 w-3.5" /> Print Card
				</button>
			</div>
		</div>

		<!-- Section toggles -->
		<div class="flex flex-wrap gap-2 text-xs print:hidden">
			{#each [['contacts', 'Vet & Emergency'], ['routine', 'Feeding & Meds'], ['notes', 'Shared Notes'], ['incidents', 'Open Incidents']] as [key, label] (key)}
				{@const k = key as SheetSection}
				<label class="inline-flex items-center gap-1.5 rounded-xl border bg-card px-2.5 py-1.5 cursor-pointer">
					<input type="checkbox" bind:checked={includedSections[k]} class="rounded" />
					<span>{label}</span>
				</label>
			{/each}
		</div>

		<!-- The printable sheet itself -->
		<div class="rounded-2xl border bg-card p-6 space-y-5 shadow-xs" data-testid="caretaker-sheet-preview">
			<div class="flex items-center justify-between border-b pb-4">
				<div class="flex items-center gap-3.5">
					{#if sheet.companion.avatarPath}
						<img
							src={sheet.companion.avatarPath}
							alt={sheet.companion.name}
							class="h-14 w-14 rounded-2xl object-cover"
						/>
					{:else}
						<div class="h-14 w-14 rounded-2xl bg-brand-gradient flex items-center justify-center text-2xl text-white">
							{SPECIES_ICON[sheet.companion.species]}
						</div>
					{/if}
					<div>
						<h4 class="font-display text-xl font-bold text-foreground">
							{sheet.companion.name} — Caretaker Sheet
						</h4>
						<p class="text-xs text-muted-foreground">
							{sheet.companion.breed ?? sheet.companion.species}
							· {formatAge(sheet.companion.dob, locale, { today, approximate: sheet.companion.dobApproximate }) ?? 'Age unknown'}
							{#if sheet.latestWeight}
								· {sheet.latestWeight.weight} {sheet.latestWeight.unit}
							{/if}
							{#if sheet.companion.microchip}
								· Chip <span class="font-mono">{sheet.companion.microchip}</span>
							{/if}
						</p>
					</div>
				</div>
				<span class="text-xs font-mono text-muted-foreground">{today}</span>
			</div>

			{#if includedSections.contacts}
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
					<div class="rounded-xl bg-surface-2 border p-3">
						<p class="font-semibold text-foreground">Veterinarian</p>
						<p class="mt-1 text-foreground/90">{sheet.vet?.name ?? '—'}</p>
						<p class="text-muted-foreground">{sheet.vet?.clinic ?? ''}</p>
						<p class="font-mono text-foreground mt-0.5">{sheet.vet?.phone ?? ''}</p>
					</div>
					<div class="rounded-xl bg-surface-2 border p-3">
						<p class="font-semibold text-foreground">Emergency Contact</p>
						<p class="mt-1 text-foreground/90">{sheet.emergency?.name ?? '—'}</p>
						<p class="font-mono text-foreground mt-0.5">{sheet.emergency?.phone ?? ''}</p>
					</div>
					<div class="rounded-xl bg-surface-2 border p-3">
						<p class="font-semibold text-foreground">Owner</p>
						{#if sheet.owners[0]}
							<p class="mt-1 text-foreground/90">{sheet.owners[0].displayName}</p>
							<p class="font-mono text-foreground mt-0.5">{sheet.owners[0].phone}</p>
						{:else}
							<p class="mt-1 text-muted-foreground">Not recorded</p>
						{/if}
					</div>
				</div>
			{/if}

			{#if includedSections.routine}
				<div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
					<div class="space-y-2">
						<h5 class="font-display font-semibold text-sm text-foreground">Daily Routine</h5>
						<div class="rounded-xl bg-surface-2 border p-3 space-y-2">
							<div>
								<span class="font-semibold text-foreground">Feeding:</span>
								<p class="text-foreground/85 mt-0.5">{sheet.schedules.feeding ?? 'Not specified'}</p>
							</div>
							<div>
								<span class="font-semibold text-foreground">Walks / Care:</span>
								<p class="text-foreground/85 mt-0.5">{sheet.schedules.walk ?? 'Not specified'}</p>
							</div>
						</div>
					</div>
					<div class="space-y-2">
						<h5 class="font-display font-semibold text-sm text-foreground">Active Medications</h5>
						<div class="rounded-xl bg-surface-2 border p-3 space-y-2">
							{#each sheet.medications as med (med.id)}
								<div class="border-b last:border-b-0 pb-2 last:pb-0">
									<p class="font-semibold text-foreground">
										{med.name} {med.dose ? `(${med.dose})` : ''}
									</p>
									{#if med.schedule.length > 0}
										<p class="text-primary">{formatMedicationSchedule(med.schedule, locale)}</p>
									{/if}
									{#if med.instructions}
										<p class="text-muted-foreground mt-0.5">{med.instructions}</p>
									{/if}
								</div>
							{:else}
								<p class="text-muted-foreground">No active medications.</p>
							{/each}
						</div>
					</div>
				</div>
			{/if}

			{#if includedSections.incidents && sheet.openIncidents.length > 0}
				<div class="rounded-xl border border-coral/30 bg-coral/8 p-3.5 text-xs space-y-1">
					<p class="font-semibold text-coral">Active Watch Items / Open Incidents</p>
					{#each sheet.openIncidents as inc (inc.id)}
						<p class="text-foreground">
							<strong>{inc.title}</strong>{#if inc.currentSeverity} ({inc.currentSeverity}){/if}{#if inc.latestUpdate?.body} — {inc.latestUpdate.body}{/if}
						</p>
					{/each}
				</div>
			{/if}

			{#if includedSections.notes && sheet.notes.length > 0}
				<div class="space-y-2">
					<h5 class="font-display font-semibold text-sm text-foreground">Shared Sitter Notes</h5>
					<div class="space-y-2.5">
						{#each sheet.notes as n (n.id)}
							<div class="rounded-xl bg-surface-2 border p-3.5">
								<p class="font-semibold text-xs text-foreground mb-1">{n.title}</p>
								<div class="prose prose-sm max-w-none text-xs">
									{@html renderMarkdown(n.body)}
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</section>

	<!-- Caretaker & Owner Notes -->
	<section class="space-y-3 print:hidden">
		<div class="flex items-center justify-between gap-2">
			<h3 class="font-display text-lg font-bold text-foreground">Notes ({notes.length})</h3>
			<button
				type="button"
				onclick={() => (showNoteForm = !showNoteForm)}
				data-testid="toggle-note-form-btn"
				class="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground hover:bg-accent"
			>
				<Plus class="h-3.5 w-3.5" /> New Note
			</button>
		</div>

		{#if showNoteForm}
			<form onsubmit={submitNote} class="rounded-2xl border bg-card p-4 space-y-3" data-testid="note-form">
				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Title</span>
						<input
							type="text"
							required
							bind:value={noteTitle}
							placeholder="Weekend sitter instructions"
							data-testid="note-title-input"
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Tags (comma separated)</span>
						<input
							type="text"
							bind:value={noteTags}
							placeholder="sitter, routine"
							class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					</label>
				</div>
				<label class="text-xs space-y-1 block">
					<span class="text-muted-foreground">Body (Markdown supported)</span>
					<textarea
						rows="4"
						required
						bind:value={noteBody}
						placeholder="- Feeding quirks&#10;- Favorite treats..."
						data-testid="note-body-input"
						class="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm font-mono text-foreground"
					></textarea>
				</label>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-4 text-xs">
						<label class="inline-flex items-center gap-1.5 cursor-pointer">
							<input type="checkbox" bind:checked={noteShared} class="rounded" />
							<span>Include on Caretaker Sheet</span>
						</label>
						<label class="inline-flex items-center gap-1.5 cursor-pointer">
							<input type="checkbox" bind:checked={notePinned} class="rounded" />
							<span>Pin to top</span>
						</label>
					</div>
					<div class="flex gap-2">
						<button
							type="button"
							onclick={() => (showNoteForm = false)}
							class="rounded-xl border px-3.5 py-2 text-xs text-muted-foreground"
						>
							Cancel
						</button>
						<button
							type="submit"
							data-testid="note-submit-btn"
							class="rounded-xl bg-brand-gradient px-4 py-2 text-xs font-medium text-white"
						>
							Save Note
						</button>
					</div>
				</div>
			</form>
		{/if}

		<div class="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="notes-list">
			{#each notes as note (note.id)}
				<article class="rounded-2xl border bg-card p-4 space-y-2">
					<div class="flex items-start justify-between gap-2">
						<div>
							<h4 class="font-semibold text-sm text-foreground flex items-center gap-1.5">
								{#if note.pinned}
									<Pin class="h-3.5 w-3.5 text-primary" />
								{/if}
								{note.title}
							</h4>
							<div class="flex flex-wrap gap-1 mt-1">
								{#if note.sharedWithCaretakers}
									<span class="rounded-full bg-teal/12 text-teal px-2 py-0.5 text-[10px] font-medium">
										On Sitter Sheet
									</span>
								{/if}
								{#each note.tags as tag (tag)}
									<span class="rounded-full bg-secondary text-muted-foreground px-2 py-0.5 text-[10px]">
										#{tag}
									</span>
								{/each}
							</div>
						</div>
						<div class="flex items-center gap-1">
							<button
								type="button"
								onclick={() => vaultStore.toggleNoteShared(note.id)}
								title="Toggle Caretaker Sheet inclusion"
								class="p-1.5 rounded-lg hover:bg-accent {note.sharedWithCaretakers ? 'text-teal' : 'text-muted-foreground'}"
							>
								<Share2 class="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								onclick={() => vaultStore.toggleNotePinned(note.id)}
								title="Pin / Unpin"
								class="p-1.5 rounded-lg hover:bg-accent {note.pinned ? 'text-primary' : 'text-muted-foreground'}"
							>
								<Pin class="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								onclick={() => vaultStore.deleteNote(note.id)}
								aria-label="Delete note"
								class="p-1.5 rounded-lg text-muted-foreground hover:text-coral"
							>
								<Trash2 class="h-3.5 w-3.5" />
							</button>
						</div>
					</div>
					<div class="prose prose-sm max-w-none text-xs">
						{@html renderMarkdown(note.body)}
					</div>
				</article>
			{/each}
		</div>
	</section>
</div>
