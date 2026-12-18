<script lang="ts">
	import { SPECIES, WEIGHT_UNITS, type Species, type WeightUnit } from '#lib/activityTypes.js';
	import { defaultWeightUnit } from '#lib/species.js';
	import { X } from '@lucide/svelte';
	import { vaultStore } from '../store.svelte';
	import type { LocalCompanion } from '../types';

	interface Props {
		open: boolean;
		editing: LocalCompanion | null;
		onClose: () => void;
	}

	let { open, editing, onClose }: Props = $props();

	let name = $state('');
	let species = $state<Species>('dog');
	let breed = $state('');
	let sex = $state<'male' | 'female' | 'unknown'>('unknown');
	let dob = $state('');
	let dobApproximate = $state(false);
	let homecomingDate = $state('');
	let weightUnit = $state<WeightUnit>('lbs');
	let microchip = $state('');
	let bio = $state('');
	let feedingSchedule = $state('');
	let walkSchedule = $state('');
	let vetName = $state('');
	let vetClinic = $state('');
	let vetPhone = $state('');
	let emergencyContactName = $state('');
	let emergencyContactPhone = $state('');
	let ownerName = $state('');
	let ownerPhone = $state('');

	$effect(() => {
		if (!open) return;
		if (editing) {
			name = editing.name;
			species = editing.species;
			breed = editing.breed;
			sex = editing.sex;
			dob = editing.dob ?? '';
			dobApproximate = editing.dobApproximate;
			homecomingDate = editing.homecomingDate ?? '';
			weightUnit = editing.weightUnit;
			microchip = editing.microchip;
			bio = editing.bio;
			feedingSchedule = editing.feedingSchedule;
			walkSchedule = editing.walkSchedule;
			vetName = editing.vetName;
			vetClinic = editing.vetClinic;
			vetPhone = editing.vetPhone;
			emergencyContactName = editing.emergencyContactName;
			emergencyContactPhone = editing.emergencyContactPhone;
			ownerName = editing.ownerName;
			ownerPhone = editing.ownerPhone;
		} else {
			name = '';
			species = 'dog';
			breed = '';
			sex = 'unknown';
			dob = '';
			dobApproximate = false;
			homecomingDate = '';
			weightUnit = 'lbs';
			microchip = '';
			bio = '';
			feedingSchedule = '';
			walkSchedule = '';
			vetName = '';
			vetClinic = '';
			vetPhone = '';
			emergencyContactName = '';
			emergencyContactPhone = '';
			ownerName = '';
			ownerPhone = '';
		}
	});

	function handleSpeciesChange() {
		if (!editing) {
			weightUnit = defaultWeightUnit(species);
		}
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!name.trim()) return;
		const payload = {
			name: name.trim(),
			species,
			breed: breed.trim(),
			sex,
			dob: dob || null,
			dobApproximate,
			homecomingDate: homecomingDate || null,
			weightUnit,
			microchip: microchip.trim(),
			avatarUrl: editing?.avatarUrl ?? null,
			bio: bio.trim(),
			feedingSchedule: feedingSchedule.trim(),
			walkSchedule: walkSchedule.trim(),
			vetName: vetName.trim(),
			vetClinic: vetClinic.trim(),
			vetPhone: vetPhone.trim(),
			emergencyContactName: emergencyContactName.trim(),
			emergencyContactPhone: emergencyContactPhone.trim(),
			ownerName: ownerName.trim(),
			ownerPhone: ownerPhone.trim()
		};
		if (editing) {
			vaultStore.updateCompanion(editing.id, payload);
		} else {
			vaultStore.addCompanion(payload);
		}
		onClose();
	}
</script>

{#if open}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
		<div class="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border bg-background p-6 shadow-2xl space-y-4" data-testid="pet-form-modal">
			<div class="flex items-center justify-between border-b pb-3">
				<h3 class="font-display text-lg font-bold text-foreground">
					{editing ? `Edit ${editing.name}` : 'Add New Companion'}
				</h3>
				<button type="button" onclick={onClose} class="p-1.5 rounded-lg text-muted-foreground hover:bg-accent">
					<X class="h-4 w-4" />
				</button>
			</div>

			<form onsubmit={handleSubmit} class="space-y-4">
				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Name *</span>
						<input
							type="text"
							required
							bind:value={name}
							placeholder="Mochi"
							data-testid="pet-name-input"
							class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
						/>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Species</span>
						<select
							bind:value={species}
							onchange={handleSpeciesChange}
							class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground capitalize"
						>
							{#each SPECIES as sp (sp)}
								<option value={sp}>{sp}</option>
							{/each}
						</select>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Breed</span>
						<input
							type="text"
							bind:value={breed}
							placeholder="Shiba Inu"
							class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"
						/>
					</label>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-4 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Date of Birth</span>
						<input type="date" bind:value={dob} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Sex</span>
						<select bind:value={sex} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground">
							<option value="male">Male</option>
							<option value="female">Female</option>
							<option value="unknown">Unknown</option>
						</select>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Weight Unit</span>
						<select bind:value={weightUnit} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground">
							{#each WEIGHT_UNITS as u (u)}
								<option value={u}>{u}</option>
							{/each}
						</select>
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Microchip ID</span>
						<input type="text" bind:value={microchip} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm font-mono text-foreground" />
					</label>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Feeding Schedule</span>
						<input type="text" bind:value={feedingSchedule} placeholder="1 cup kibble at 8am and 6pm" class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Walk / Care Routine</span>
						<input type="text" bind:value={walkSchedule} placeholder="Two 20-minute walks daily" class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Veterinarian</span>
						<input type="text" bind:value={vetName} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Clinic Name</span>
						<input type="text" bind:value={vetClinic} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Clinic Phone</span>
						<input type="text" bind:value={vetPhone} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Emergency Contact Name</span>
						<input type="text" bind:value={emergencyContactName} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
					<label class="text-xs space-y-1">
						<span class="text-muted-foreground">Emergency Phone</span>
						<input type="text" bind:value={emergencyContactPhone} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground" />
					</label>
				</div>

				<label class="text-xs space-y-1 block">
					<span class="text-muted-foreground">Bio & Personality</span>
					<textarea rows="2" bind:value={bio} class="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground"></textarea>
				</label>

				<div class="flex justify-end gap-2 pt-2 border-t">
					<button type="button" onclick={onClose} class="rounded-xl border px-4 py-2 text-xs font-medium text-muted-foreground">
						Cancel
					</button>
					<button
						type="submit"
						data-testid="pet-form-submit-btn"
						class="rounded-xl bg-brand-gradient px-5 py-2 text-xs font-medium text-white shadow-xs hover:brightness-110"
					>
						{editing ? 'Save Changes' : 'Create Passport'}
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}
