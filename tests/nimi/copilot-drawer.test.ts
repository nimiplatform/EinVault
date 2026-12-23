// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const alpha = { id: 'alpha', name: 'Alpha', species: 'dog', isActive: true };
const beta = { id: 'beta', name: 'Beta', species: 'cat', isActive: true };
const records = {
  asOf: '2026-12-01',
  authenticated: true,
  viewer: { userId: 'alice', displayName: 'Alice', role: 'admin' },
  activePetCount: 2,
  pets: [alpha, beta],
  healthEvents: [], medications: [], weights: [], reminders: [],
  dailyLogs: [], journalEntries: [], notes: [],
};
const makeShell = () => Object.assign(new EventTarget(), {
  snapshot: {
    identity: { status: 'signed-in', viewKey: 'alice' },
    runtime: { status: 'connected' },
    view: { viewKey: 'connected', scope: {} as object | null },
    revoked: false,
  },
});
let shell: ReturnType<typeof makeShell>;
const streamTurn = vi.fn(async (_request: { messages: { text: string }[] }) => ({
  async *[Symbol.asyncIterator]() {
    yield { type: 'completed' };
  },
}));
const read = vi.fn(async () => Response.json(records));
vi.mock('../../src-nimi/shell-bootstrap.js', () => ({ initNimiShellForEinVault: () => shell }));
vi.mock('@nimiplatform/app-shell', () => ({
  isNimiConnectionRequiredResult: () => false,
  requireNimiRuntime: async () => ({
    ok: true,
    scope: {
      signal: new AbortController().signal,
      client: { ai: { text: { streamTurn } } },
    },
  }),
}));

function selectPet(id: string) {
  const select = document.querySelector('select')!;
  select.value = id;
  select.dispatchEvent(new Event('change'));
}

async function open(route: string) {
  window.history.replaceState({}, '', route);
  await import('../../src-nimi/overlay.js');
  document.querySelector<HTMLButtonElement>('.ev-nimi-fab')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('option').length).toBe(3));
  return {
    generate: document.querySelector<HTMLButtonElement>('.ev-nimi-btn-primary')!,
    select: document.querySelector('select')!,
    prompt: document.querySelector('textarea')!,
  };
}

describe('Pet Care Copilot generation scope', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', read);
    vi.resetModules();
    shell = makeShell();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    document.body.replaceChildren();
  });

  it.each(['beta', ''])('keeps the manual selection "%s" on a pet route', async (id) => {
    const { generate, select } = await open('/alpha/health');
    expect(select.value).toBe('alpha');
    selectPet(id);
    generate.click();
    await vi.waitFor(() => expect(streamTurn).toHaveBeenCalledOnce());
    const system = streamTurn.mock.calls[0][0].messages[0].text;
    expect(system).toContain('Beta (cat)');
    expect(system.includes('Alpha (dog)')).toBe(id === '');
    expect(select.value).toBe(id);
  });

  it.each([
    ['removed', { pets: [alpha], activePetCount: 1 }],
    ['archived', { pets: [alpha, { ...beta, isActive: false }], activePetCount: 1 }],
    ['account changed', { viewer: { ...records.viewer, userId: 'bob' } }],
    ['permissions changed', { viewer: { ...records.viewer, role: 'caretaker' } }],
  ])('requires a fresh selection when the scope changes (%s)', async (_, update) => {
    const { generate, select } = await open('/overview');
    selectPet('beta');
    read.mockImplementationOnce(async () => Response.json({ ...records, ...update }));
    generate.click();
    await vi.waitFor(() => expect(select.selectedIndex).toBe(-1));
    expect(streamTurn).not.toHaveBeenCalled();
    expect(generate.disabled).toBe(true);
    selectPet('');
    expect(generate.disabled).toBe(false);
  });

  it('requires confirmation if the list behind all active pets changes', async () => {
    const { generate, select } = await open('/overview');
    expect(select.value).toBe('');
    const changed = { ...records, pets: [alpha, { ...beta, id: 'charlie', name: 'Charlie' }] };
    read.mockImplementationOnce(async () => Response.json(changed));
    generate.click();
    await vi.waitFor(() => expect(select.selectedIndex).toBe(-1));
    expect(streamTurn).not.toHaveBeenCalled();
    selectPet('');
    read.mockImplementationOnce(async () => Response.json(changed));
    generate.click();
    await vi.waitFor(() => expect(streamTurn).toHaveBeenCalledOnce());
    expect(streamTurn.mock.calls[0][0].messages[0].text).toContain('Charlie (cat)');
  });

  it('does not send the default prompt if the local session expires during refresh', async () => {
    const { generate, select, prompt } = await open('/alpha');
    prompt.value = 'Private prompt';
    prompt.dispatchEvent(new Event('input'));
    read.mockImplementationOnce(async () => Response.json({ initialized: true }, { status: 401 }));
    generate.click();
    await vi.waitFor(() => expect(select.disabled).toBe(true));
    expect(generate.disabled).toBe(true);
    expect(streamTurn).not.toHaveBeenCalled();
    expect(prompt.value).toBe('');
  });

  it.each(['selection', 'revocation', 'identity', 'disconnect', 'stop'])('cancels on %s during refresh', async (change) => {
    const { generate, prompt } = await open('/alpha');
    const pending = Promise.withResolvers<Response>();
    read.mockReturnValueOnce(pending.promise);
    prompt.value = 'First draft';
    prompt.dispatchEvent(new Event('input'));
    generate.click();
    if (change === 'selection') {
      selectPet('beta');
      selectPet('alpha');
    } else if (change === 'stop') {
      document.querySelector<HTMLButtonElement>('.ev-nimi-btn-secondary')!.click();
    } else {
      if (change === 'revocation') shell.snapshot.revoked = true;
      else if (change === 'identity') shell.snapshot.identity.viewKey = 'bob';
      else shell.snapshot.view.scope = null;
      shell.dispatchEvent(new Event('nimi:state-change'));
    }
    pending.resolve(Response.json(records));
    await vi.waitFor(() => expect(document.querySelector('.ev-nimi-summary-head')).toBeTruthy());
    expect(streamTurn).not.toHaveBeenCalled();
    expect(prompt.value).toBe(change === 'revocation' || change === 'identity' ? '' : 'First draft');
  });

  it('ignores a late refresh after closing and reopening the drawer', async () => {
    const { generate, select } = await open('/alpha');
    const pending = Promise.withResolvers<Response>();
    read.mockReturnValueOnce(pending.promise);
    generate.click();
    document.querySelector<HTMLButtonElement>('.ev-nimi-close')!.click();
    window.history.replaceState({}, '', '/beta');
    document.querySelector<HTMLButtonElement>('.ev-nimi-fab')!.click();
    await vi.waitFor(() => expect(select.value).toBe('beta'));
    pending.resolve(Response.json({ initialized: true }, { status: 401 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(streamTurn).not.toHaveBeenCalled();
    expect(select.value).toBe('beta');
    expect(generate.disabled).toBe(false);
  });
});
