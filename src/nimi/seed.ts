import { addDaysYmd, localDateISO } from '#lib/date.js';
import type { EinVaultData } from './types';

function isoAtOffsetDays(now: Date, dayOffset: number, hour = 9, minute = 0): string {
	const d = new Date(now);
	d.setDate(d.getDate() + dayOffset);
	d.setHours(hour, minute, 0, 0);
	return d.toISOString();
}

export function createSeedVault(now: Date = new Date()): EinVaultData {
	const today = localDateISO(now);

	return {
		schemaVersion: 1,
		activeCompanionId: 'seed-comp-ein',
		settings: {
			locale: 'en',
			theme: 'system',
			currency: 'USD',
			timeFormat: null
		},
		companions: [
			{
				id: 'seed-comp-ein',
				name: 'Ein',
				species: 'dog',
				breed: 'Pembroke Welsh Corgi',
				sex: 'male',
				dob: '2022-03-15',
				dobApproximate: true,
				homecomingDate: '2022-05-20',
				weightUnit: 'lbs',
				microchip: '981020012345678',
				avatarUrl: './demo-assets/ein-01.jpg',
				bio: 'A Pembroke Welsh Corgi with a quiet secret: calm, observant, and suspiciously good at chess. Patient, affectionate, and deeply motivated by dried sardines.',
				feedingSchedule: 'Half cup of salmon kibble at 7:00 AM and 6:00 PM with a splash of warm water.',
				walkSchedule: 'Two 25-minute neighborhood walks — after breakfast and before dusk.',
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				vetPhone: '(555) 287-3300',
				emergencyContactName: 'Annie',
				emergencyContactPhone: '(555) 010-1979',
				ownerName: 'Jet Black',
				ownerPhone: '(555) 010-1998',
				isActive: true
			},
			{
				id: 'seed-comp-edward',
				name: 'Edward',
				species: 'dog',
				breed: 'Mixed breed (mostly mischief)',
				sex: 'female',
				dob: '2024-09-02',
				dobApproximate: false,
				homecomingDate: '2024-11-10',
				weightUnit: 'lbs',
				microchip: '981020087654321',
				avatarUrl: './demo-assets/edward-01.jpg',
				bio: 'Pure chaos with a wagging tail. Treats every closed door as a personal puzzle and loves fetch sessions at the park.',
				feedingSchedule: '1 cup puppy-formula kibble at 7:30 AM and 5:30 PM; training treats during walks.',
				walkSchedule: 'One long fetch run in the afternoon plus short morning and bedtime loops.',
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				vetPhone: '(555) 287-3300',
				emergencyContactName: 'Mr. Appledelhi',
				emergencyContactPhone: '(555) 010-2244',
				ownerName: 'Jet Black',
				ownerPhone: '(555) 010-1998',
				isActive: true
			},
			{
				id: 'seed-comp-julia',
				name: 'Julia',
				species: 'cat',
				breed: 'Russian Blue',
				sex: 'female',
				dob: '2021-11-20',
				dobApproximate: false,
				homecomingDate: '2022-01-14',
				weightUnit: 'lbs',
				microchip: '981020055512345',
				avatarUrl: null,
				bio: 'Elegant, observant, and strictly on her own schedule. Appears silently exactly five minutes before dinner.',
				feedingSchedule: 'Half pouch wet food at 7:00 AM and 7:00 PM; measured indoor dry kibble in puzzle feeder.',
				walkSchedule: '15-minute wand-toy session every evening. Scoop litter morning and night.',
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				vetPhone: '(555) 287-3300',
				emergencyContactName: 'Annie',
				emergencyContactPhone: '(555) 010-1979',
				ownerName: 'Jet Black',
				ownerPhone: '(555) 010-1998',
				isActive: true
			}
		],
		weights: [
			{
				id: 'w-ein-1',
				companionId: 'seed-comp-ein',
				weight: 28.6,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -220, 10, 0),
				notes: 'Post-winter weigh-in'
			},
			{
				id: 'w-ein-2',
				companionId: 'seed-comp-ein',
				weight: 28.1,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -165, 10, 0),
				notes: 'Switched to measured scoop'
			},
			{
				id: 'w-ein-3',
				companionId: 'seed-comp-ein',
				weight: 27.6,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -110, 10, 0),
				notes: 'Annual wellness exam'
			},
			{
				id: 'w-ein-4',
				companionId: 'seed-comp-ein',
				weight: 27.4,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -55, 10, 0),
				notes: 'Steady weight'
			},
			{
				id: 'w-ein-5',
				companionId: 'seed-comp-ein',
				weight: 27.1,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -9, 9, 30),
				notes: 'Vet scale check — ideal corgi body score 5/9'
			},
			{
				id: 'w-edward-1',
				companionId: 'seed-comp-edward',
				weight: 24.5,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -120, 11, 0),
				notes: 'Growth spurt'
			},
			{
				id: 'w-edward-2',
				companionId: 'seed-comp-edward',
				weight: 27.8,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -45, 11, 0),
				notes: 'Healthy lean muscle'
			},
			{
				id: 'w-edward-3',
				companionId: 'seed-comp-edward',
				weight: 29.2,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -6, 11, 0),
				notes: 'Nearly adult weight'
			},
			{
				id: 'w-julia-1',
				companionId: 'seed-comp-julia',
				weight: 9.6,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -150, 9, 0),
				notes: 'Home scale'
			},
			{
				id: 'w-julia-2',
				companionId: 'seed-comp-julia',
				weight: 9.4,
				unit: 'lbs',
				recordedAt: isoAtOffsetDays(now, -20, 9, 0),
				notes: 'Consistent indoor weight'
			}
		],
		healthEvents: [
			{
				id: 'he-ein-rabies',
				companionId: 'seed-comp-ein',
				type: 'vaccination',
				title: 'Rabies 3-Year Booster',
				at: isoAtOffsetDays(now, -110, 10, 30),
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				notes: 'Lot #RB-20418, left rear flank. Zero post-vaccine soreness. Valid 3 years.',
				costMinor: 4200,
				currency: 'USD'
			},
			{
				id: 'he-ein-dhpp',
				companionId: 'seed-comp-ein',
				type: 'vaccination',
				title: 'DHPP Core Booster + Bordetella',
				at: isoAtOffsetDays(now, -110, 10, 45),
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				notes: 'Intranasal Bordetella plus annual DHPP check. Heartworm snap test negative.',
				costMinor: 8900,
				currency: 'USD'
			},
			{
				id: 'he-ein-ears',
				companionId: 'seed-comp-ein',
				type: 'vet_visit',
				title: 'Seasonal Itchy Ears Recheck',
				at: isoAtOffsetDays(now, -14, 15, 0),
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				notes: 'Mild spring pollen sensitivity in right ear canal. Prescribed low-dose Apoquel daily for 30 days and weekly gentle ear wipe.',
				costMinor: 7500,
				currency: 'USD'
			},
			{
				id: 'he-ein-limp',
				companionId: 'seed-comp-ein',
				type: 'incident',
				title: 'Mild stiffness after long hike',
				at: isoAtOffsetDays(now, -4, 18, 30),
				vetName: '',
				vetClinic: '',
				notes: 'Slight hesitation jumping onto sofa after muddy trail walk. Resting well after evening walk; monitor for 3 days.',
				costMinor: null,
				currency: 'USD',
				resolved: false,
				severity: 'mild'
			},
			{
				id: 'he-edward-vax',
				companionId: 'seed-comp-edward',
				type: 'vaccination',
				title: 'DHPP + Leptospirosis Booster',
				at: isoAtOffsetDays(now, -65, 14, 0),
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				notes: 'Completed young adult series. Great energy at clinic.',
				costMinor: 9400,
				currency: 'USD'
			},
			{
				id: 'he-julia-fvrcp',
				companionId: 'seed-comp-julia',
				type: 'vaccination',
				title: 'FVRCP Annual Wellness & Dental Check',
				at: isoAtOffsetDays(now, -40, 11, 15),
				vetName: 'Dr. Bacchus',
				vetClinic: 'Animal Treasure Veterinary',
				notes: 'Teeth look clean; mild tartar on upper premolars. Recommend dental treats.',
				costMinor: 11200,
				currency: 'USD'
			}
		],
		medications: [
			{
				id: 'med-ein-apoquel',
				companionId: 'seed-comp-ein',
				name: 'Apoquel 5.4mg',
				dose: '1 tablet',
				instructions: 'Give with morning meal (tuck inside a small piece of sardine if hesitant).',
				startedOn: addDaysYmd(today, -14),
				endedOn: addDaysYmd(today, 16),
				supplyId: 'sup-apoquel',
				doseUnits: 1,
				schedule: [
					{
						unit: 'day',
						interval: 1,
						anchor: 'interval',
						anchorValue: null,
						timeOfDay: '07:30'
					}
				],
				doses: [
					{
						id: 'dose-ein-1',
						givenAt: isoAtOffsetDays(now, -1, 7, 35),
						note: 'Taken happily with breakfast',
						source: 'manual'
					}
				]
			},
			{
				id: 'med-ein-heartgard',
				companionId: 'seed-comp-ein',
				name: 'Heartgard Plus Chew',
				dose: '1 beef chew (26–50 lbs)',
				instructions: 'Monthly heartworm & intestinal parasite preventative on the 1st of each month.',
				startedOn: addDaysYmd(today, -180),
				endedOn: null,
				supplyId: 'sup-heartgard',
				doseUnits: 1,
				schedule: [
					{
						unit: 'month',
						interval: 1,
						anchor: 'day_of_month',
						anchorValue: 1,
						timeOfDay: '09:00'
					}
				],
				doses: [
					{
						id: 'dose-ein-hg-1',
						givenAt: isoAtOffsetDays(now, -22, 9, 10),
						note: 'Chewed completely',
						source: 'reminder'
					}
				]
			},
			{
				id: 'med-julia-rev',
				companionId: 'seed-comp-julia',
				name: 'Revolution Plus Topical',
				dose: '1 pipette (5.6–11 lbs)',
				instructions: 'Apply to skin at base of skull where she cannot lick.',
				startedOn: addDaysYmd(today, -120),
				endedOn: null,
				supplyId: null,
				doseUnits: 1,
				schedule: [
					{
						unit: 'month',
						interval: 1,
						anchor: 'day_of_month',
						anchorValue: 15,
						timeOfDay: '19:00'
					}
				],
				doses: [
					{
						id: 'dose-julia-1',
						givenAt: isoAtOffsetDays(now, -18, 19, 15),
						note: 'Applied after dinner',
						source: 'manual'
					}
				]
			}
		],
		supplies: [
			{
				id: 'sup-apoquel',
				name: 'Apoquel 5.4mg Tablets',
				kind: 'counted',
				unit: 'tablets',
				quantity: 8,
				lastsDays: null,
				stockedOn: addDaysYmd(today, -14),
				stockedUnits: 1,
				expiresOn: addDaysYmd(today, 220),
				lowStockAt: 10,
				costMinor: 6400,
				currency: 'USD',
				notes: 'Refill through Animal Treasure Veterinary portal.',
				companionIds: ['seed-comp-ein']
			},
			{
				id: 'sup-heartgard',
				name: 'Heartgard Plus Chews',
				kind: 'counted',
				unit: 'chews',
				quantity: 5,
				lastsDays: null,
				stockedOn: addDaysYmd(today, -60),
				stockedUnits: 1,
				expiresOn: addDaysYmd(today, 300),
				lowStockAt: 2,
				costMinor: 5899,
				currency: 'USD',
				notes: 'Blue box (26–50 lbs).',
				companionIds: ['seed-comp-ein', 'seed-comp-edward']
			},
			{
				id: 'sup-kibble',
				name: 'Salmon & Oats Kibble (15 lb bag)',
				kind: 'duration',
				unit: 'bags',
				quantity: null,
				lastsDays: 30,
				stockedOn: addDaysYmd(today, -24),
				stockedUnits: 1,
				expiresOn: addDaysYmd(today, 180),
				lowStockAt: null,
				costMinor: 5450,
				currency: 'USD',
				notes: 'Keep bin lid latched — Edward knows how to nose it open.',
				companionIds: ['seed-comp-ein', 'seed-comp-edward']
			},
			{
				id: 'sup-litter',
				name: 'Unscented Tofu Cat Litter',
				kind: 'duration',
				unit: 'bags',
				quantity: null,
				lastsDays: 21,
				stockedOn: addDaysYmd(today, -10),
				stockedUnits: 2,
				expiresOn: null,
				lowStockAt: null,
				costMinor: 3200,
				currency: 'USD',
				notes: 'Two bags stored in hallway closet.',
				companionIds: ['seed-comp-julia']
			}
		],
		reminders: [
			{
				id: 'rem-ein-apoquel-today',
				companionId: 'seed-comp-ein',
				type: 'medication',
				title: 'Morning Apoquel 5.4mg',
				description: '1 tablet with breakfast.',
				dueAt: isoAtOffsetDays(now, 0, 19, 30),
				completedAt: null,
				isRecurring: true,
				recurrenceUnit: 'day',
				recurrenceInterval: 1,
				recurrenceAnchor: 'interval',
				recurrenceAnchorValue: null,
				medicationId: 'med-ein-apoquel'
			},
			{
				id: 'rem-ein-ear-wipe',
				companionId: 'seed-comp-ein',
				type: 'grooming',
				title: 'Weekly gentle ear wipe & nail trim check',
				description: 'Use vet-approved cotton pad; reward with dried sardine.',
				dueAt: isoAtOffsetDays(now, -1, 10, 0),
				completedAt: null,
				isRecurring: true,
				recurrenceUnit: 'week',
				recurrenceInterval: 1,
				recurrenceAnchor: 'interval',
				recurrenceAnchorValue: null,
				medicationId: null
			},
			{
				id: 'rem-ein-recheck',
				companionId: 'seed-comp-ein',
				type: 'vet',
				title: 'Follow-up ear & leg check with Dr. Bacchus',
				description: 'Ask whether Apoquel can taper off after pollen season.',
				dueAt: isoAtOffsetDays(now, 6, 14, 0),
				completedAt: null,
				isRecurring: false,
				recurrenceUnit: null,
				recurrenceInterval: null,
				recurrenceAnchor: null,
				recurrenceAnchorValue: null,
				medicationId: null
			},
			{
				id: 'rem-edward-heartworm',
				companionId: 'seed-comp-edward',
				type: 'medication',
				title: 'Monthly Heartgard Chew',
				description: 'Give with evening meal.',
				dueAt: isoAtOffsetDays(now, 4, 18, 0),
				completedAt: null,
				isRecurring: true,
				recurrenceUnit: 'month',
				recurrenceInterval: 1,
				recurrenceAnchor: 'day_of_month',
				recurrenceAnchorValue: 1,
				medicationId: null
			},
			{
				id: 'rem-julia-dental',
				companionId: 'seed-comp-julia',
				type: 'vet',
				title: '6-month dental checkup',
				description: 'Check upper premolars.',
				dueAt: isoAtOffsetDays(now, 18, 11, 0),
				completedAt: null,
				isRecurring: false,
				recurrenceUnit: null,
				recurrenceInterval: null,
				recurrenceAnchor: null,
				recurrenceAnchorValue: null,
				medicationId: null
			}
		],
		notes: [
			{
				id: 'note-ein-sitter',
				companionId: 'seed-comp-ein',
				title: 'Notes for sitter',
				body: 'Responds to hand signals better than words. Keep him away from unattended laptops — he will step on the keyboard. Favorite high-value treat is **dried sardines** in the top pantry jar.\n\n- Afraid of loud thunderstorms; sits calmly under the study desk with his blanket.\n- Wipe paws with the towel by the mudroom door after rainy walks.',
				pinned: true,
				sharedWithCaretakers: true,
				tags: ['sitter', 'routine'],
				updatedAt: isoAtOffsetDays(now, -3, 12, 0)
			},
			{
				id: 'note-ein-commands',
				companionId: 'seed-comp-ein',
				title: 'Commands & hand signals',
				body: '- **Sit** — flat palm raised\n- **Down** — palm lowered toward floor\n- **Spin** — circle one finger\n- **Leave it** — closed fist before rewarding',
				pinned: false,
				sharedWithCaretakers: true,
				tags: ['training'],
				updatedAt: isoAtOffsetDays(now, -12, 16, 0)
			},
			{
				id: 'note-ein-vet-q',
				companionId: 'seed-comp-ein',
				title: 'Questions for Dr. Bacchus',
				body: '- Should we switch salmon kibble if seasonal ear itching returns?\n- Is a joint supplement helpful now that Ein is 4?',
				pinned: false,
				sharedWithCaretakers: false,
				tags: ['vet'],
				updatedAt: isoAtOffsetDays(now, -2, 20, 0)
			},
			{
				id: 'note-edward-sitter',
				companionId: 'seed-comp-edward',
				title: 'Notes for sitter',
				body: 'Double-check the backyard gate latch every time. Keep shoes on the top rack and offer a frozen Kong before leaving the house.',
				pinned: true,
				sharedWithCaretakers: true,
				tags: ['sitter'],
				updatedAt: isoAtOffsetDays(now, -5, 10, 0)
			},
			{
				id: 'note-julia-sitter',
				companionId: 'seed-comp-julia',
				title: 'Notes for sitter',
				body: 'Strict indoor cat — never leave the balcony door cracked. She will pretend she was not fed breakfast; check the whiteboard magnet.',
				pinned: true,
				sharedWithCaretakers: true,
				tags: ['sitter'],
				updatedAt: isoAtOffsetDays(now, -8, 10, 0)
			}
		],
		moods: [
			{ id: 'm-1', companionId: 'seed-comp-ein', date: addDaysYmd(today, -12), mood: 'great', note: 'Loved park walk' },
			{ id: 'm-2', companionId: 'seed-comp-ein', date: addDaysYmd(today, -10), mood: 'good', note: 'Normal appetite' },
			{ id: 'm-3', companionId: 'seed-comp-ein', date: addDaysYmd(today, -8), mood: 'great', note: 'Playful evening' },
			{ id: 'm-4', companionId: 'seed-comp-ein', date: addDaysYmd(today, -6), mood: 'good', note: 'Calm rainy day' },
			{ id: 'm-5', companionId: 'seed-comp-ein', date: addDaysYmd(today, -4), mood: 'off', note: 'Mild hind-leg stiffness after trail' },
			{ id: 'm-6', companionId: 'seed-comp-ein', date: addDaysYmd(today, -2), mood: 'good', note: 'Walking smoothly again' },
			{ id: 'm-7', companionId: 'seed-comp-ein', date: addDaysYmd(today, -1), mood: 'great', note: 'Zoomies after dinner' },
			{ id: 'm-8', companionId: 'seed-comp-ein', date: today, mood: 'great', note: 'Bright eyes & eager for breakfast' },
			{ id: 'm-9', companionId: 'seed-comp-edward', date: today, mood: 'great', note: 'Endless fetch energy' },
			{ id: 'm-10', companionId: 'seed-comp-julia', date: today, mood: 'good', note: 'Sunbathing on windowsill' }
		],
		activities: [
			{
				id: 'act-ein-1',
				companionId: 'seed-comp-ein',
				type: 'meal',
				at: isoAtOffsetDays(now, 0, 7, 15),
				durationMinutes: null,
				note: 'Breakfast kibble + warm water'
			},
			{
				id: 'act-ein-2',
				companionId: 'seed-comp-ein',
				type: 'walk',
				at: isoAtOffsetDays(now, 0, 7, 45),
				durationMinutes: 25,
				note: 'Morning neighborhood loop'
			},
			{
				id: 'act-julia-1',
				companionId: 'seed-comp-julia',
				type: 'meal',
				at: isoAtOffsetDays(now, 0, 7, 10),
				durationMinutes: null,
				note: 'Morning wet food'
			}
		]
	};
}
