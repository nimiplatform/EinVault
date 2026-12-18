import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	getNimiShell: vi.fn(),
	waitForNimiShell: vi.fn(),
	requireNimiRuntime: vi.fn()
}));

vi.mock('@nimiplatform/app-shell', () => ({
	NIMI_CONNECTION_REQUIRED_REASON_CODE: 'NIMI_CONNECTION_REQUIRED',
	isNimiConnectionRequiredResult: (val: unknown) =>
		Boolean(
			val &&
				typeof val === 'object' &&
				(val as { ok?: unknown }).ok === false &&
				(val as { reasonCode?: unknown }).reasonCode === 'NIMI_CONNECTION_REQUIRED'
		),
	isNimiSlotReady: (slot: { ready?: boolean; posture?: string } | null | undefined) =>
		Boolean(slot && (slot.ready ?? /^(?:local|cloud|external)-configured$/u.test(slot.posture ?? ''))),
	getNimiShell: mocks.getNimiShell,
	waitForNimiShell: mocks.waitForNimiShell,
	requireNimiRuntime: mocks.requireNimiRuntime
}));

import {
	SLOT_CARE,
	SLOT_OCR,
	attachPassiveNimiLifecycle,
	extractVetDocumentWithOcr,
	formatDocumentOcrText,
	isEinVaultSlotConfigured,
	streamCareAssistantTurn
} from './nimi-adapter';

class FakeEventTarget extends EventTarget {}

describe('EinVault Nimi Runtime adapter', () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it('checks real Nimi slot posture strings accurately', () => {
		expect(isEinVaultSlotConfigured({ slotId: 'care', posture: 'local-configured' } as never)).toBe(
			true
		);
		expect(isEinVaultSlotConfigured({ slotId: 'care', posture: 'cloud-configured' } as never)).toBe(
			true
		);
		expect(
			isEinVaultSlotConfigured({ slotId: 'care', posture: 'external-configured' } as never)
		).toBe(true);
		expect(isEinVaultSlotConfigured({ slotId: 'care', posture: 'not-configured' } as never)).toBe(
			false
		);
		expect(
			isEinVaultSlotConfigured({ slotId: 'care', posture: 'local-unavailable' } as never)
		).toBe(false);
		expect(isEinVaultSlotConfigured(null)).toBe(false);
	});

	it('attaches passively without calling requireNimiRuntime and preserves data on transient disconnect', () => {
		const fakeShell = new FakeEventTarget();
		mocks.getNimiShell.mockReturnValue(fakeShell);

		const onAbortInFlightWork = vi.fn();
		const onAccountSessionCleared = vi.fn();

		const detach = attachPassiveNimiLifecycle({
			onAbortInFlightWork,
			onAccountSessionCleared
		});

		// Zero active runtime prompts on startup!
		expect(mocks.requireNimiRuntime).not.toHaveBeenCalled();

		// Transient disconnect (retained: true): abort in-flight work ONLY, never clear local data/session!
		fakeShell.dispatchEvent(
			new CustomEvent('nimi:scope-change', {
				detail: { scope: null, retained: true, reason: 'transient-disconnect' }
			})
		);
		expect(onAbortInFlightWork).toHaveBeenCalledTimes(1);
		expect(onAccountSessionCleared).not.toHaveBeenCalled();

		// Genuine sign-out (retained: false): triggers both callbacks
		fakeShell.dispatchEvent(
			new CustomEvent('nimi:scope-change', {
				detail: { scope: null, retained: false, reason: 'signed-out' }
			})
		);
		expect(onAbortInFlightWork).toHaveBeenCalledTimes(2);
		expect(onAccountSessionCleared).toHaveBeenCalledTimes(1);

		detach();
	});

	it('returns connection-required quietly when Nimi Runtime is not connected', async () => {
		mocks.requireNimiRuntime.mockResolvedValue({
			ok: false,
			reason: 'disconnected',
			reasonCode: 'NIMI_CONNECTION_REQUIRED',
			prompted: true,
			slotId: SLOT_CARE
		});

		const onDelta = vi.fn();
		const res = await streamCareAssistantTurn({
			feature: 'Pet Care Assistant',
			messages: [{ role: 'user', text: 'Draft sitter card' }],
			onDelta
		});

		expect(res).toEqual({ status: 'connection-required' });
		expect(onDelta).not.toHaveBeenCalled();
	});

	it('streams text deltas cleanly via care slot and resolves completed text', async () => {
		const scopeController = new AbortController();
		const cancel = vi.fn(async () => {});

		async function* mockEvents() {
			yield { type: 'delta', sequence: '1', traceId: 't1', itemIndex: 0, text: '## Ein ' };
			yield { type: 'delta', sequence: '2', traceId: 't1', itemIndex: 0, text: 'Sitter Card' };
			yield { type: 'completed', sequence: '3', traceId: 't1', finishReason: 'stop' };
		}

		const streamTurn = vi.fn(async () => ({
			[Symbol.asyncIterator]: () => mockEvents(),
			cancel
		}));

		mocks.requireNimiRuntime.mockResolvedValue({
			ok: true,
			scope: {
				signal: scopeController.signal,
				client: { ai: { text: { streamTurn } } }
			}
		});

		const chunks: string[] = [];
		const res = await streamCareAssistantTurn({
			feature: 'Pet Care Assistant',
			messages: [{ role: 'user', text: 'Draft sitter card for Ein' }],
			onDelta: (chunk) => chunks.push(chunk)
		});

		expect(streamTurn).toHaveBeenCalledWith({
			selection: { slotId: SLOT_CARE },
			messages: [{ role: 'user', text: 'Draft sitter card for Ein' }]
		});
		expect(chunks).toEqual(['## Ein ', 'Sitter Card']);
		expect(res).toEqual({ status: 'completed', text: '## Ein Sitter Card' });
	});

	it('cancels in-flight AI stream cleanly when scope.signal aborts on disconnect', async () => {
		const scopeController = new AbortController();
		const cancel = vi.fn(async () => {});

		async function* slowEvents() {
			yield { type: 'delta', sequence: '1', traceId: 't2', itemIndex: 0, text: 'Partial ' };
			scopeController.abort();
			yield { type: 'delta', sequence: '2', traceId: 't2', itemIndex: 0, text: 'ignored' };
		}

		mocks.requireNimiRuntime.mockResolvedValue({
			ok: true,
			scope: {
				signal: scopeController.signal,
				client: {
					ai: {
						text: {
							streamTurn: async () => ({
								[Symbol.asyncIterator]: () => slowEvents(),
								cancel
							})
						}
					}
				}
			}
		});

		const res = await streamCareAssistantTurn({
			feature: 'Pet Care Assistant',
			messages: [{ role: 'user', text: 'Draft vet prep' }],
			onDelta: () => {}
		});

		expect(cancel).toHaveBeenCalledTimes(1);
		expect(res).toEqual({ status: 'canceled', text: 'Partial ' });
	});

	it('handles failed stream turn events gracefully', async () => {
		const scopeController = new AbortController();
		async function* failEvents() {
			yield {
				type: 'failed',
				sequence: '1',
				traceId: 't3',
				reasonCode: 'MODEL_UNAVAILABLE',
				actionHint: 'retry_later'
			};
		}

		mocks.requireNimiRuntime.mockResolvedValue({
			ok: true,
			scope: {
				signal: scopeController.signal,
				client: {
					ai: {
						text: {
							streamTurn: async () => ({
								[Symbol.asyncIterator]: () => failEvents(),
								cancel: async () => {}
							})
						}
					}
				}
			}
		});

		const res = await streamCareAssistantTurn({
			feature: 'Pet Care Assistant',
			messages: [{ role: 'user', text: 'Checklist' }],
			onDelta: () => {}
		});

		expect(res.status).toBe('failed');
		if (res.status === 'failed') {
			expect(res.message).toContain('MODEL_UNAVAILABLE');
		}
	});

	it('runs optional Vet Record OCR via document-ocr slot and formats extracted lines', async () => {
		const scopeController = new AbortController();

		const uploadStream = vi.fn(async () => ({
			artifactId: 'art-vax-1',
			sizeBytes: 4,
			mimeType: 'image/png'
		}));
		const submit = vi.fn(async () => ({
			job: { jobId: 'job-ocr-1', status: 'running' }
		}));
		const subscribe = vi.fn(async () => ({
			async *[Symbol.asyncIterator]() {
				yield { job: { jobId: 'job-ocr-1', status: 'completed' } };
			},
			cancel: async () => {}
		}));
		const get = vi.fn(async () => ({
			job: { jobId: 'job-ocr-1', status: 'completed' },
			documentOcr: {
				imageArtifactId: 'art-vax-1',
				width: 800,
				height: 600,
				words: [
					{ text: 'Rabies', blockIndex: 0, lineIndex: 0, box: { x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.15 } },
					{ text: 'Booster', blockIndex: 0, lineIndex: 0, box: { x1: 0.25, y1: 0.1, x2: 0.4, y2: 0.15 } },
					{ text: 'Lot #RB-99', blockIndex: 0, lineIndex: 1, box: { x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.25 } }
				]
			}
		}));

		mocks.requireNimiRuntime.mockResolvedValue({
			ok: true,
			scope: {
				signal: scopeController.signal,
				client: {
					ai: {
						artifacts: { uploadStream },
						scenarioJobs: { submit, subscribe, get, cancel: vi.fn() }
					}
				}
			}
		});

		const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'vaccine.png', {
			type: 'image/png'
		});
		const res = await extractVetDocumentWithOcr(pngFile);

		expect(mocks.requireNimiRuntime).toHaveBeenCalledWith(
			expect.objectContaining({ slotId: SLOT_OCR, action: 'ai' })
		);
		expect(submit).toHaveBeenCalledWith(
			expect.objectContaining({ type: 'document-ocr', imageArtifactId: 'art-vax-1' }),
			{ selection: { slotId: SLOT_OCR } }
		);
		expect(res).toEqual({
			status: 'completed',
			text: 'Rabies Booster\nLot #RB-99'
		});
	});

	it('rejects unsupported file formats before calling requireNimiRuntime', async () => {
		const txtFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
		const res = await extractVetDocumentWithOcr(txtFile);

		expect(res.status).toBe('failed');
		expect(mocks.requireNimiRuntime).not.toHaveBeenCalled();
		expect(formatDocumentOcrText(undefined)).toBe('');
	});
});
