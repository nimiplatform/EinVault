<script lang="ts">
	import type { Locale } from '#lib/i18n/index.js';
	import { setContext, type Snippet } from 'svelte';

	interface Props {
		locale: Locale;
		children: Snippet;
	}

	let { locale, children }: Props = $props();
	// LocaleScope is remounted inside {#key locale}, so capturing the prop on init is intentional.
	// svelte-ignore state_referenced_locally
	setContext('locale', locale);
</script>

{@render children()}
