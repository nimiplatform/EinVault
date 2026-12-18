<script lang="ts">
	import type { Locale } from '#lib/i18n/index.js';
	import { renderMarkdown } from '#lib/markdown.js';
	import {
		BellPlus,
		BookmarkPlus,
		Check,
		ClipboardCopy,
		FileImage,
		Loader2,
		Sparkles,
		Square,
		X
	} from '@lucide/svelte';
	import {
		extractVetDocumentWithOcr,
		streamCareAssistantTurn
	} from '../nimi-adapter';
	import {
		buildCareAssistantMessages,
		extractSuggestedReminders,
		type CareAssistantMode
	} from '../prompts';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		open: boolean;
		mode: CareAssistantMode;
		companion: LocalCompanion;
		locale: Locale;
		onClose: () => void;
		onRegisterAbort: (abortFn: () => void) => void;
	}

	let {
		open,
		mode = $bindable(),
		companion,
		locale,
		onClose,
		onRegisterAbort
	}: Props = $props();

	let extraInstructions = $state('');
	let scannedText = $state('');
	let outputText = $state('');
	let streaming = $state(false);
	let ocrLoading = $state(false);
	let errorMessage = $state('');
	let savedNoteFeedback = $state(false);
	let savedReminderFeedback = $state('');
	let copiedFeedback = $state(false);

	let activeController: AbortController | null = null;

	function abortInFlight() {
		if (activeController) {
			activeController.abort();
			activeController = null;
		}
		streaming = false;
		ocrLoading = false;
	}

	$effect(() => {
		onRegisterAbort(abortInFlight);
	});

	const MODES: { id: CareAssistantMode; label: string; hint: string }[] = [
		{
			id: 'sitter-handoff',
			label: 'Sitter Handoff Card',
			hint: 'Printable feeding, meds, vet contacts & quirks card'
		},
		{
			id: 'vet-prep',
			label: 'Vet Visit Prep',
			hint: 'Weight trend, vaccines, meds & questions to ask'
		},
		{
			id: 'wellness-checklist',
			label: 'Wellness Checklist',
			hint: 'Actionable checklist from reminders & supplies'
		}
	];

	async function handleGenerate() {
		if (streaming) return;
		errorMessage = '';
		savedNoteFeedback = false;
		savedReminderFeedback = '';
		outputText = '';

		const controller = new AbortController();
		activeController = controller;
		streaming = true;

		try {
			const messages = buildCareAssistantMessages({
				companion,
				data: vaultStore.data,
				mode,
				extraInstructions,
				scannedDocumentText: scannedText,
				locale
			});

			const result = await streamCareAssistantTurn({
				feature: 'Pet Care Assistant',
				messages,
				signal: controller.signal,
				onDelta: (_chunk, fullText) => {
					outputText = fullText;
				}
			});

			if (result.status === 'connection-required') {
				// Nimi Center handles connection / model configuration guidance quietly.
				return;
			}
			if (result.status === 'failed') {
				errorMessage = result.message;
			} else if (result.text) {
				outputText = result.text;
			}
		} finally {
			if (activeController === controller) {
				activeController = null;
			}
			streaming = false;
		}
	}

	async function handleOcrFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || ocrLoading) return;

		errorMessage = '';
		const controller = new AbortController();
		activeController = controller;
		ocrLoading = true;

		try {
			const result = await extractVetDocumentWithOcr(file, controller.signal);
			if (result.status === 'connection-required') {
				return;
			}
			if (result.status === 'completed') {
				scannedText = result.text;
			} else if (result.status === 'failed') {
				errorMessage = result.message;
			}
		} finally {
			if (activeController === controller) {
				activeController = null;
			}
			ocrLoading = false;
		}
	}

	function saveAsNote() {
		if (!outputText.trim()) return;
		const titleByMode: Record<CareAssistantMode, string> = {
			'sitter-handoff': `Sitter Handoff Card — ${companion.name}`,
			'vet-prep': `Vet Visit Prep — ${companion.name}`,
			'wellness-checklist': `Care & Wellness Checklist — ${companion.name}`
		};
		vaultStore.addNote({
			companionId: companion.id,
			title: titleByMode[mode],
			body: outputText,
			pinned: mode === 'sitter-handoff',
			sharedWithCaretakers: mode === 'sitter-handoff',
			tags: mode === 'sitter-handoff' ? ['sitter', 'handoff'] : [mode]
		});
		savedNoteFeedback = true;
		setTimeout(() => (savedNoteFeedback = false), 2500);
	}

	function addToReminders() {
		if (!outputText.trim()) return;
		const extracted = extractSuggestedReminders(outputText);
		const tomorrow = new Date(Date.now() + 86_400_000);
		tomorrow.setHours(10, 0, 0, 0);

		if (extracted.length > 0) {
			for (const title of extracted) {
				vaultStore.addReminder({
					companionId: companion.id,
					type: mode === 'vet-prep' ? 'vet' : 'other',
					title,
					description: `Added from ${companion.name}'s ${mode} summary.`,
					dueAt: tomorrow.toISOString()
				});
			}
			savedReminderFeedback = `Added ${extracted.length} reminder${extracted.length > 1 ? 's' : ''}`;
		} else {
			vaultStore.addReminder({
				companionId: companion.id,
				type: mode === 'vet-prep' ? 'vet' : 'other',
				title:
					mode === 'vet-prep'
						? `Review vet visit prep for ${companion.name}`
						: `Review ${companion.name}'s care handoff`,
				description: outputText.slice(0, 280),
				dueAt: tomorrow.toISOString()
			});
			savedReminderFeedback = 'Added 1 follow-up reminder';
		}
		setTimeout(() => (savedReminderFeedback = ''), 2500);
	}

	async function copyOutput() {
		if (!outputText.trim() || typeof navigator === 'undefined' || !navigator.clipboard) return;
		await navigator.clipboard.writeText(outputText);
		copiedFeedback = true;
		setTimeout(() => (copiedFeedback = false), 2000);
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-label="AI Care Assistant">
		<div
			class="w-full max-w-xl bg-background border-l shadow-2xl flex flex-col h-full animate-slide-in-right"
			data-testid="nimi-pet-ai-drawer"
		>
			<!-- Drawer Header -->
			<div class="px-5 py-4 border-b flex items-center justify-between gap-3">
				<div class="flex items-center gap-2.5 min-w-0">
					<div class="h-9 w-9 rounded-xl bg-brand-gradient text-white flex items-center justify-center shrink-0">
						<Sparkles class="h-4 w-4" />
					</div>
					<div class="min-w-0">
						<h3 class="font-display font-bold text-base text-foreground truncate">
							AI Care Assistant
						</h3>
						<p class="text-xs text-muted-foreground truncate">
							Grounded in {companion.name}'s local records
						</p>
					</div>
				</div>
				<button
					type="button"
					onclick={onClose}
					data-testid="nimi-pet-ai-close"
					class="rounded-xl p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
					aria-label="Close AI Care Assistant"
				>
					<X class="h-4 w-4" />
				</button>
			</div>

			<!-- Body -->
			<div class="flex-1 overflow-y-auto p-5 space-y-4">
				<!-- Model selector pill (ONLY inside AI drawer when open) -->
				<div class="flex items-center justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5">
					<span class="text-xs font-medium text-muted-foreground">Care Model</span>
					<nimi-model-pill slot-id="care"></nimi-model-pill>
				</div>

				<!-- Mode Picker -->
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
					{#each MODES as m (m.id)}
						<button
							type="button"
							onclick={() => (mode = m.id)}
							data-testid="nimi-pet-ai-mode-{m.id}"
							class="text-left rounded-xl border p-2.5 transition-colors {mode === m.id
								? 'border-primary bg-primary/10 text-foreground'
								: 'bg-card text-muted-foreground hover:text-foreground'}"
						>
							<p class="text-xs font-semibold">{m.label}</p>
							<p class="text-[11px] text-muted-foreground mt-0.5 leading-snug">{m.hint}</p>
						</button>
					{/each}
				</div>

				<!-- Extra instructions + Optional OCR scan -->
				<div class="space-y-2">
					<div class="flex items-center justify-between gap-2">
						<label for="ai-care-extra" class="text-xs font-medium text-muted-foreground">
							Extra context or dates (optional)
						</label>
						<label class="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer">
							{#if ocrLoading}
								<Loader2 class="h-3.5 w-3.5 animate-spin" /> Scanning...
							{:else}
								<FileImage class="h-3.5 w-3.5" /> Scan Vaccine / Vet Photo
							{/if}
							<input
								type="file"
								accept="image/png,image/jpeg,image/webp,image/gif"
								class="sr-only"
								data-testid="nimi-pet-ocr-input"
								onchange={handleOcrFile}
								disabled={ocrLoading || streaming}
							/>
						</label>
					</div>
					<textarea
						id="ai-care-extra"
						rows="3"
						bind:value={extraInstructions}
						data-testid="nimi-pet-ai-input"
						placeholder="e.g. Weekend sitter arriving Friday 5 PM through Sunday evening; highlight thunder anxiety and sardine treats."
						class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
					></textarea>

					{#if scannedText}
						<div class="rounded-xl border bg-surface-2 p-2.5 text-xs space-y-1">
							<div class="flex items-center justify-between">
								<span class="font-medium text-teal">Scanned Document Attached</span>
								<button
									type="button"
									onclick={() => (scannedText = '')}
									class="text-muted-foreground hover:text-foreground"
								>
									Clear
								</button>
							</div>
							<p class="text-muted-foreground line-clamp-3 whitespace-pre-line font-mono text-[11px]">
								{scannedText}
							</p>
						</div>
					{/if}
				</div>

				<!-- Primary Action Row -->
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={handleGenerate}
						disabled={streaming || ocrLoading}
						data-testid="nimi-pet-ai-generate"
						class="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-gradient px-4 py-2.5 text-sm font-medium text-white shadow-xs hover:brightness-110 disabled:opacity-60"
					>
						{#if streaming}
							<Loader2 class="h-4 w-4 animate-spin" /> Drafting...
						{:else}
							<Sparkles class="h-4 w-4" /> Generate {MODES.find((m) => m.id === mode)?.label}
						{/if}
					</button>
					{#if streaming}
						<button
							type="button"
							onclick={abortInFlight}
							data-testid="nimi-pet-ai-cancel"
							class="inline-flex items-center gap-1.5 rounded-xl border border-coral/30 bg-coral/10 px-3.5 py-2.5 text-xs font-medium text-coral hover:bg-coral/20"
						>
							<Square class="h-3.5 w-3.5" /> Stop
						</button>
					{/if}
				</div>

				{#if errorMessage}
					<div class="rounded-xl border border-coral/30 bg-coral/10 px-3.5 py-2.5 text-xs text-coral">
						{errorMessage}
					</div>
				{/if}

				<!-- Streaming Output -->
				{#if outputText}
					<div class="rounded-2xl border bg-card p-4 space-y-3" data-testid="nimi-pet-ai-output">
						<div class="prose prose-sm max-w-none text-sm">
							{@html renderMarkdown(outputText)}
						</div>

						{#if !streaming}
							<div class="border-t pt-3 flex flex-wrap items-center gap-2">
								<button
									type="button"
									onclick={saveAsNote}
									data-testid="nimi-pet-ai-save-note"
									class="inline-flex items-center gap-1.5 rounded-xl bg-primary/12 border border-primary/25 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20"
								>
									{#if savedNoteFeedback}
										<Check class="h-3.5 w-3.5" /> Saved to Notes
									{:else}
										<BookmarkPlus class="h-3.5 w-3.5" /> Save to Caretaker Notes
									{/if}
								</button>

								<button
									type="button"
									onclick={addToReminders}
									data-testid="nimi-pet-ai-add-reminder"
									class="inline-flex items-center gap-1.5 rounded-xl border bg-surface-2 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
								>
									<BellPlus class="h-3.5 w-3.5" />
									{savedReminderFeedback || 'Add as Reminders'}
								</button>

								<button
									type="button"
									onclick={copyOutput}
									data-testid="nimi-pet-ai-copy"
									class="inline-flex items-center gap-1.5 rounded-xl border bg-surface-2 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
								>
									{#if copiedFeedback}
										<Check class="h-3.5 w-3.5 text-teal" /> Copied
									{:else}
										<ClipboardCopy class="h-3.5 w-3.5" /> Copy
									{/if}
								</button>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
