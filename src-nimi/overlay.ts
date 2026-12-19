import { initNimiShellForEinVault } from './shell-bootstrap.js';
import {
  fetchLivePetSnapshot,
  runPetCareCopilotStream,
  type EinVaultLiveSnapshot,
} from './pet-care-copilot.js';

function isEmbeddedFrame(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return true;
  }
  return window.self !== window.top;
}

function isEinVaultDarkTheme(): boolean {
  return document.documentElement?.classList.contains('dark') ?? false;
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function mountPetCareCopilotDrawer(): void {
  if (document.getElementById('ev-nimi-copilot-root')) {
    return;
  }

  const root = createElement('div');
  root.id = 'ev-nimi-copilot-root';

  // On-demand floating trigger — zero permanent Nimi status bars or connection badges.
  const fab = createElement('button', 'ev-nimi-fab', 'Pet Care Copilot');
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Open Pet Care Copilot');
  fab.title = 'Pet Care Copilot (Alt+E)';

  const backdrop = createElement('div', 'ev-nimi-backdrop');
  backdrop.hidden = true;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'ev-nimi-dialog-title');

  const panel = createElement('div', 'ev-nimi-panel');

  const header = createElement('div', 'ev-nimi-header');
  const titleWrap = createElement('div');
  const title = createElement('h2', 'ev-nimi-title', 'Pet Care Copilot');
  title.id = 'ev-nimi-dialog-title';
  const subtitle = createElement(
    'p',
    'ev-nimi-subtitle',
    'Grounded in live pets, vaccinations, medications, weights, reminders, and care logs from your local EinVault SQLite database.',
  );
  titleWrap.append(title, subtitle);

  const closeBtn = createElement('button', 'ev-nimi-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close Pet Care Copilot');
  header.append(titleWrap, closeBtn);

  const body = createElement('div', 'ev-nimi-body');
  const summaryBox = createElement('div', 'ev-nimi-summary');

  const scopeRow = createElement('div', 'ev-nimi-scope-row');
  const scopeLabel = createElement('label', 'ev-nimi-label', 'Focus pet:');
  scopeLabel.htmlFor = 'ev-nimi-pet-select';
  const petSelect = createElement('select', 'ev-nimi-select');
  petSelect.id = 'ev-nimi-pet-select';
  petSelect.setAttribute('aria-label', 'Select pet scope');
  const allOpt = createElement('option', undefined, 'All active pets');
  allOpt.value = '';
  petSelect.append(allOpt);
  scopeRow.append(scopeLabel, petSelect);

  const presetsRow = createElement('div', 'ev-nimi-presets');
  const presetPrompts = [
    {
      label: 'Health timeline summary',
      prompt: 'Summarize the health timeline for my selected pet(s), including vaccinations, vet visits, weight trend, incidents, and recent daily care logs.',
    },
    {
      label: 'Vaccines & med schedule',
      prompt: 'Review all active medications, recent doses, and upcoming or overdue vaccination and care reminders in chronological order.',
    },
    {
      label: 'Vet visit prep notes',
      prompt: 'Prepare a concise vet-visit briefing covering weight history, recent vaccinations, active medications, recent journal moods/logs, and practical questions to ask our veterinarian.',
    },
    {
      label: 'Sitter handoff brief',
      prompt: 'Draft a clear pet sitter handoff checklist with feeding schedule, walk/activity routine, active medications, upcoming reminders, and vet/emergency contacts.',
    },
  ];

  const promptInput = createElement('textarea', 'ev-nimi-input');
  promptInput.rows = 3;
  promptInput.placeholder =
    'Ask for a health timeline summary, vaccination/medication reminder review, or vet-visit prep notes...';
  promptInput.setAttribute('aria-label', 'Pet Care Copilot prompt');

  for (const preset of presetPrompts) {
    const chip = createElement('button', 'ev-nimi-chip', preset.label);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      promptInput.value = preset.prompt;
      promptInput.focus();
    });
    presetsRow.append(chip);
  }

  const actionsRow = createElement('div', 'ev-nimi-actions');
  const runBtn = createElement('button', 'ev-nimi-btn ev-nimi-btn-primary', 'Generate');
  runBtn.type = 'button';
  const cancelBtn = createElement('button', 'ev-nimi-btn ev-nimi-btn-secondary', 'Stop');
  cancelBtn.type = 'button';
  cancelBtn.hidden = true;
  const refreshBtn = createElement('button', 'ev-nimi-btn ev-nimi-btn-secondary', 'Refresh Records');
  refreshBtn.type = 'button';
  actionsRow.append(runBtn, cancelBtn, refreshBtn);

  const disclaimer = createElement(
    'p',
    'ev-nimi-disclaimer',
    'Informational only — not veterinary diagnosis or medical advice. Always consult a licensed veterinarian for clinical decisions or urgent pet health concerns.',
  );

  const noticeBox = createElement('div', 'ev-nimi-notice');
  noticeBox.hidden = true;

  const outputBox = createElement('pre', 'ev-nimi-output');
  outputBox.hidden = true;

  body.append(summaryBox, scopeRow, presetsRow, promptInput, actionsRow, disclaimer, noticeBox, outputBox);
  panel.append(header, body);
  backdrop.append(panel);
  root.append(fab, backdrop);
  document.body.appendChild(root);

  let latestSnapshot: EinVaultLiveSnapshot | null = null;
  let activeAbort: AbortController | null = null;

  const syncThemeClass = () => {
    panel.classList.toggle('ev-nimi-dark', isEinVaultDarkTheme());
  };

  const setNotice = (message: string | null, isError = false) => {
    if (!message) {
      noticeBox.hidden = true;
      noticeBox.textContent = '';
      noticeBox.classList.remove('ev-nimi-notice-error');
      return;
    }
    noticeBox.hidden = false;
    noticeBox.textContent = message;
    noticeBox.classList.toggle('ev-nimi-notice-error', isError);
  };

  const renderSummary = (snapshot: EinVaultLiveSnapshot) => {
    summaryBox.replaceChildren();
    const activeMeds = snapshot.medications.filter((m) => m.isActive).length;
    const overdueCount = snapshot.reminders.filter((r) => r.isOverdue).length;
    const head = createElement(
      'div',
      'ev-nimi-summary-head',
      `Live SQLite Vault: ${snapshot.activePetCount} active pet(s) · ${snapshot.healthEvents.length} health event(s) · ${activeMeds} active med(s) · ${snapshot.reminders.length} open reminder(s)${overdueCount > 0 ? ` (${overdueCount} overdue)` : ''}`,
    );
    summaryBox.append(head);

    const prevSelected = petSelect.value;
    petSelect.replaceChildren();
    const allOption = createElement('option', undefined, `All active pets (${snapshot.activePetCount})`);
    allOption.value = '';
    petSelect.append(allOption);

    const activePets = snapshot.pets.filter((p) => p.isActive);
    for (const pet of activePets) {
      const opt = createElement('option', undefined, `${pet.name} (${pet.species})`);
      opt.value = pet.id;
      petSelect.append(opt);
    }
    if (prevSelected && activePets.some((p) => p.id === prevSelected)) {
      petSelect.value = prevSelected;
    }

    if (activePets.length > 0) {
      const tags = createElement('div', 'ev-nimi-summary-tags');
      for (const pet of activePets.slice(0, 6)) {
        const wt = pet.latestWeight ? ` · ${pet.latestWeight.weight} ${pet.latestWeight.unit}` : '';
        tags.append(
          createElement(
            'span',
            'ev-nimi-tag',
            `${pet.name} (${pet.species})${wt} · ${pet.openReminderCount} rem · ${pet.activeMedicationCount} med`,
          ),
        );
      }
      summaryBox.append(tags);
    } else {
      summaryBox.append(
        createElement(
          'div',
          'ev-nimi-summary-empty',
          snapshot.initialized
            ? 'Add a companion in EinVault to summarize live health timelines, vaccines, medications, and vet prep notes.'
            : 'Complete EinVault first-time setup and add a companion to start tracking local SQLite pet records.',
        ),
      );
    }
  };

  const loadSnapshot = async () => {
    summaryBox.textContent = 'Reading live pet records from EinVault SQLite...';
    try {
      latestSnapshot = await fetchLivePetSnapshot();
      renderSummary(latestSnapshot);
    } catch (error) {
      summaryBox.textContent =
        error instanceof Error ? error.message : 'Unable to read live EinVault SQLite database.';
    }
  };

  const openModal = () => {
    syncThemeClass();
    backdrop.hidden = false;
    setNotice(null);
    void loadSnapshot();
    promptInput.focus();
  };

  const closeModal = () => {
    activeAbort?.abort();
    activeAbort = null;
    backdrop.hidden = true;
  };

  fab.addEventListener('click', openModal);
  closeBtn.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeModal();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.altKey && (event.key === 'e' || event.key === 'E')) {
      event.preventDefault();
      if (backdrop.hidden) openModal();
      else closeModal();
    } else if (event.key === 'Escape' && !backdrop.hidden) {
      closeModal();
    }
  });

  refreshBtn.addEventListener('click', () => {
    void loadSnapshot();
  });

  cancelBtn.addEventListener('click', () => {
    activeAbort?.abort();
  });

  runBtn.addEventListener('click', async () => {
    if (activeAbort) return;
    setNotice(null);
    if (!latestSnapshot) {
      await loadSnapshot();
    }
    if (!latestSnapshot) {
      setNotice('Could not read live EinVault SQLite records.', true);
      return;
    }

    const controller = new AbortController();
    activeAbort = controller;
    runBtn.disabled = true;
    cancelBtn.hidden = false;
    outputBox.hidden = false;
    outputBox.textContent = 'Drafting pet care summary via Nimi Runtime...';

    try {
      const result = await runPetCareCopilotStream({
        prompt: promptInput.value,
        snapshot: latestSnapshot,
        selectedPetId: petSelect.value || undefined,
        signal: controller.signal,
        onDelta: (text) => {
          outputBox.textContent = text;
        },
      });

      if (result.status === 'completed') {
        outputBox.textContent = result.text;
      } else if (result.status === 'connection-required') {
        outputBox.hidden = true;
        setNotice(
          'Connect to Nimi Center and configure the Pet Care Copilot model slot to generate summaries. Your local EinVault SQLite data stays untouched.',
        );
      } else if (result.status === 'canceled') {
        setNotice('Generation stopped.');
      } else {
        setNotice(result.message, true);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Pet Care Copilot failed.', true);
    } finally {
      activeAbort = null;
      runBtn.disabled = false;
      cancelBtn.hidden = true;
    }
  });
}

function boot(): void {
  if (isEmbeddedFrame()) {
    return;
  }
  initNimiShellForEinVault();
  mountPetCareCopilotDrawer();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
