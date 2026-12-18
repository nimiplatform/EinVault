/// <reference types="svelte" />

declare namespace svelteHTML {
	interface IntrinsicElements {
		'nimi-shell': {
			'app-id'?: string;
			'access-mode'?: string;
			'surface-tone'?: string;
			'hide-handle'?: boolean;
			id?: string;
			class?: string;
		};
		'nimi-model-pill': {
			'slot-id': string;
			id?: string;
			class?: string;
		};
	}
}
