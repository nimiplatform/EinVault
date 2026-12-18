import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';
import { svelte, vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
	const isWebCarrier =
		mode === 'web' ||
		mode === 'web-release' ||
		process.env.NIMI_APP_CARRIER === 'web';
	const outDir = path.resolve(
		repoRoot,
		isWebCarrier ? 'dist-web' : 'dist/renderer'
	);

	return {
		base: './',
		publicDir: path.resolve(repoRoot, 'static'),
		resolve: {
			alias: [
				{
					find: /^#lib\/(.+)\.js$/,
					replacement: path.resolve(repoRoot, 'src/lib/$1')
				},
				{
					find: /^#lib\/(.+)$/,
					replacement: path.resolve(repoRoot, 'src/lib/$1')
				},
				{
					find: '$app/env',
					replacement: path.resolve(repoRoot, 'src/nimi/shims/app-env.ts')
				}
			]
		},
		plugins: [
			nimiAppVitePlugin({
				root: repoRoot,
				...(isWebCarrier ? { env: { NIMI_APP_CARRIER: 'web' } } : {})
			}),
			tailwindcss(),
			svelte({
				preprocess: vitePreprocess()
			})
		],
		server: {
			host: '127.0.0.1',
			port: 4433,
			strictPort: true
		},
		build: {
			outDir,
			emptyOutDir: true
		},
		test: {
			include: [
				'src/nimi/**/*.test.ts',
				'src/lib/age.test.ts',
				'src/lib/careStatus.test.ts',
				'src/lib/caretakerSheet.test.ts',
				'src/lib/celebrations.test.ts',
				'src/lib/date.test.ts',
				'src/lib/health.test.ts',
				'src/lib/medications.test.ts',
				'src/lib/money.test.ts',
				'src/lib/moodTrend.test.ts',
				'src/lib/notes.test.ts',
				'src/lib/reminderBuckets.test.ts',
				'src/lib/reminderLeadTimes.test.ts',
				'src/lib/reminderRecurrence.test.ts',
				'src/lib/species.test.ts',
				'src/lib/supplies.test.ts',
				'src/lib/timeFormat.test.ts',
				'src/lib/weightChart.test.ts',
				'src/lib/activitySubtypes.test.ts',
				'src/lib/activityTime.test.ts',
				'src/lib/customActivities.test.ts',
				'src/lib/markdown.test.ts',
				'src/lib/markdown-plain.test.ts',
				'src/lib/components/localTime.test.ts',
				'src/lib/i18n/index.test.ts'
			],
			environment: 'node',
			env: {
				TZ: 'UTC'
			}
		}
	};
});
