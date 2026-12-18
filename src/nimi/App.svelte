<script lang="ts">
	import { formatAge } from '#lib/age.js';
	import { localDateISO } from '#lib/date.js';
	import { LOCALE_LABELS, SUPPORTED_LOCALES, type Locale } from '#lib/i18n/index.js';
	import { SPECIES_ICON } from '#lib/species.js';
	import PawLogo from '#lib/components/PawLogo.svelte';
	import {
		Bell,
		ClipboardList,
		Download,
		HeartPulse,
		LayoutDashboard,
		Moon,
		Package,
		Pill,
		Plus,
		Sparkles,
		Sun,
		Upload
	} from '@lucide/svelte';
	import { onMount } from 'svelte';
	import AiCareDrawer from './components/AiCareDrawer.svelte';
	import HealthTab from './components/HealthTab.svelte';
	import LocaleScope from './components/LocaleScope.svelte';
	import MedicationsTab from './components/MedicationsTab.svelte';
	import OverviewTab from './components/OverviewTab.svelte';
	import PetFormModal from './components/PetFormModal.svelte';
	import RemindersTab from './components/RemindersTab.svelte';
	import SheetNotesTab from './components/SheetNotesTab.svelte';
	import SuppliesTab from './components/SuppliesTab.svelte';
	import { attachPassiveNimiLifecycle } from './nimi-adapter';
	import type { CareAssistantMode } from './prompts';
	import { computeCompanionCareStatus } from './storage';
	import { vaultStore } from './store.svelte';
	import type { LocalCompanion } from './types';

	type TabId = 'overview' | 'health' | 'medications' | 'supplies' | 'reminders' | 'sheet';

	let activeTab = $state<TabId>('overview');
	let aiDrawerOpen = $state(false);
	let aiMode = $state<CareAssistantMode>('sitter-handoff');
	let petModalOpen = $state(false);
	let editingPet = $state<LocalCompanion | null>(null);
	let importMessage = $state('');

	let abortAiWork: () => void = () => {};

	const companion = $derived(vaultStore.activeCompanion);
	const locale = $derived(vaultStore.data.settings.locale);
	const today = $derived(localDateISO(new Date()));

	onMount(() => {
		vaultStore.applyTheme(vaultStore.data.settings.theme);

		// Passive lifecycle binding: ONLY cancels in-flight AI work on disconnect.
		// NEVER calls requireNimiRuntime on startup and NEVER wipes pet records on disconnect.
		const detach = attachPassiveNimiLifecycle({
			onAbortInFlightWork: () => {
				abortAiWork();
			}
		});
		return () => detach();
	});

	function openAiWithMode(mode: CareAssistantMode) {
		aiMode = mode;
		aiDrawerOpen = true;
	}

	function toggleTheme() {
		const isDark =
			typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
		vaultStore.setTheme(isDark ? 'light' : 'dark');
	}

	function handleExport() {
		const json = vaultStore.exportJson();
		const blob = new Blob([json], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `einvault-backup-${today}.json`;
		a.click();
		URL.revokeObjectURL(url);
	}

	async function handleImport(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const text = await file.text();
		const res = vaultStore.importJson(text);
		importMessage = res.ok ? 'Backup imported cleanly.' : (res.error ?? 'Import failed.');
		setTimeout(() => (importMessage = ''), 3000);
	}

	const NAV_ITEMS: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
		{ id: 'overview', label: 'Passport Overview', icon: LayoutDashboard },
		{ id: 'health', label: 'Health & Weight', icon: HeartPulse },
		{ id: 'medications', label: 'Medications', icon: Pill },
		{ id: 'supplies', label: 'Supplies', icon: Package },
		{ id: 'reminders', label: 'Reminders', icon: Bell },
		{ id: 'sheet', label: 'Sitter Sheet & Notes', icon: ClipboardList }
	];
</script>

<div class="min-h-screen bg-background text-foreground flex flex-col lg:flex-row">
	<!-- Left Sidebar -->
	<aside class="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r bg-card/70 flex flex-col print:hidden">
		<!-- Brand Header -->
		<div class="px-5 py-4 border-b flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5">
				<div class="h-9 w-9 rounded-xl bg-brand-gradient text-white flex items-center justify-center shadow-xs">
					<PawLogo class="h-5 w-5" />
				</div>
				<div>
					<h1 class="font-display font-bold text-lg leading-none tracking-tight text-foreground">
						EinVault
					</h1>
					<p class="text-[11px] text-muted-foreground mt-0.5">Pet Health Passport</p>
				</div>
			</div>
			<button
				type="button"
				onclick={toggleTheme}
				class="h-8 w-8 rounded-xl border bg-surface-2 flex items-center justify-center text-muted-foreground hover:text-foreground"
				aria-label="Toggle color theme"
			>
				<Sun class="h-4 w-4 hidden dark:block" />
				<Moon class="h-4 w-4 block dark:hidden" />
			</button>
		</div>

		<!-- Companions Switcher -->
		<div class="p-4 border-b space-y-2">
			<div class="flex items-center justify-between">
				<span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
					Companions
				</span>
				<button
					type="button"
					onclick={() => {
						editingPet = null;
						petModalOpen = true;
					}}
					data-testid="add-pet-btn"
					class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors"
				>
					<Plus class="h-3 w-3" /> Add Pet
				</button>
			</div>

			<div class="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
				{#each vaultStore.data.companions as pet (pet.id)}
					{@const petStatus = computeCompanionCareStatus(pet.id, vaultStore.data)}
					{@const active = pet.id === companion.id}
					<button
						type="button"
						onclick={() => vaultStore.setActiveCompanion(pet.id)}
						data-testid="pet-select-{pet.id}"
						class="shrink-0 lg:w-full flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors {active
							? 'border-primary/40 bg-primary/10 text-foreground'
							: 'border-transparent hover:bg-accent text-muted-foreground hover:text-foreground'}"
					>
						{#if pet.avatarUrl}
							<img src={pet.avatarUrl} alt={pet.name} class="h-8 w-8 rounded-lg object-cover shrink-0" />
						{:else}
							<div class="h-8 w-8 rounded-lg bg-secondary flex items-center justify-center text-base shrink-0">
								{SPECIES_ICON[pet.species]}
							</div>
						{/if}
						<div class="min-w-0 flex-1">
							<p class="text-xs font-semibold truncate text-foreground">{pet.name}</p>
							<p class="text-[11px] text-muted-foreground truncate">
								{formatAge(pet.dob, locale, { today, style: 'short', approximate: pet.dobApproximate }) ?? pet.species}
							</p>
						</div>
						<span
							title={petStatus}
							class="h-2 w-2 rounded-full shrink-0 {petStatus === 'needs-attention'
								? 'bg-coral'
								: petStatus === 'due-today'
									? 'bg-gold'
									: 'bg-teal'}"
						></span>
					</button>
				{/each}
			</div>
		</div>

		<!-- Section Nav -->
		<nav class="p-3 flex lg:flex-col gap-1 overflow-x-auto flex-1" aria-label="Companion Sections">
			{#each NAV_ITEMS as item (item.id)}
				{@const Icon = item.icon}
				<button
					type="button"
					onclick={() => (activeTab = item.id)}
					data-testid="nav-{item.id}"
					class="shrink-0 lg:w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors {activeTab === item.id
						? 'bg-primary text-primary-foreground shadow-xs'
						: 'text-muted-foreground hover:bg-accent hover:text-foreground'}"
				>
					<Icon class="h-4 w-4 shrink-0" />
					<span>{item.label}</span>
				</button>
			{/each}
		</nav>

		<!-- Footer: Locale + Offline Backup Export/Import -->
		<div class="p-4 border-t space-y-2.5 text-xs">
			<div class="flex items-center justify-between gap-2">
				<span class="text-muted-foreground">Language</span>
				<select
					value={locale}
					onchange={(e) => vaultStore.setLocale((e.currentTarget as HTMLSelectElement).value as Locale)}
					class="rounded-lg border border-input bg-background px-2 py-1 text-xs text-foreground"
					aria-label="Language"
				>
					{#each SUPPORTED_LOCALES as loc (loc)}
						<option value={loc}>{LOCALE_LABELS[loc]}</option>
					{/each}
				</select>
			</div>

			<div class="grid grid-cols-2 gap-1.5">
				<button
					type="button"
					onclick={handleExport}
					data-testid="export-json-btn"
					class="inline-flex items-center justify-center gap-1 rounded-xl border bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-accent"
				>
					<Download class="h-3 w-3" /> Export JSON
				</button>
				<label
					class="inline-flex items-center justify-center gap-1 rounded-xl border bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-accent cursor-pointer"
				>
					<Upload class="h-3 w-3" /> Import JSON
					<input
						type="file"
						accept="application/json"
						class="sr-only"
						onchange={handleImport}
					/>
				</label>
			</div>
			{#if importMessage}
				<p class="text-[11px] text-teal">{importMessage}</p>
			{/if}
		</div>
	</aside>

	<!-- Main Content Column -->
	<div class="flex-1 min-w-0 flex flex-col">
		<!-- Clean Top Header (ZERO Nimi connection banners or guest pills) -->
		<header class="sticky top-0 z-20 border-b bg-background/90 backdrop-blur-md px-5 py-3.5 flex items-center justify-between gap-3 print:hidden">
			<div class="min-w-0">
				<p class="text-xs text-muted-foreground">
					{companion.name} · {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
				</p>
			</div>

			<button
				type="button"
				onclick={() => (aiDrawerOpen = true)}
				data-testid="nimi-pet-ai-btn"
				class="inline-flex items-center gap-2 rounded-xl bg-brand-gradient px-3.5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110 transition-all"
			>
				<Sparkles class="h-3.5 w-3.5" />
				<span>AI Care Assistant</span>
			</button>
		</header>

		<main class="flex-1 p-5 sm:p-6 max-w-5xl w-full mx-auto">
			{#key locale}
				<LocaleScope {locale}>
					{#if activeTab === 'overview'}
						<OverviewTab
							{companion}
							{locale}
							onOpenTab={(tab) => (activeTab = tab)}
							onOpenAi={openAiWithMode}
							onEditPet={() => {
								editingPet = companion;
								petModalOpen = true;
							}}
						/>
					{:else if activeTab === 'health'}
						<HealthTab {companion} {locale} />
					{:else if activeTab === 'medications'}
						<MedicationsTab {companion} {locale} />
					{:else if activeTab === 'supplies'}
						<SuppliesTab {companion} {locale} />
					{:else if activeTab === 'reminders'}
						<RemindersTab {companion} {locale} />
					{:else if activeTab === 'sheet'}
						<SheetNotesTab
							{companion}
							{locale}
							onOpenAiSitter={() => openAiWithMode('sitter-handoff')}
						/>
					{/if}
				</LocaleScope>
			{/key}
		</main>
	</div>
</div>

<AiCareDrawer
	open={aiDrawerOpen}
	bind:mode={aiMode}
	{companion}
	{locale}
	onClose={() => (aiDrawerOpen = false)}
	onRegisterAbort={(fn) => (abortAiWork = fn)}
/>

<PetFormModal
	open={petModalOpen}
	editing={editingPet}
	onClose={() => (petModalOpen = false)}
/>
