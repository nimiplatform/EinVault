import type { NimiShellElement } from '@nimiplatform/app-shell';
import { initNimiShellForEinVault } from './shell-bootstrap.js';
import { bindNimiShellLifecycle } from './shell-lifecycle.js';
import { createCopilotDrawerController } from './copilot-session.js';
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

function mountPetCareCopilotDrawer(shell: NimiShellElement | null): void {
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
    'Read-only summaries grounded in your signed-in EinVault SQLite records (pets, vaccinations, medications, weights, reminders, and care logs).',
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
      prompt:
        'Summarize the health timeline for my selected pet(s), including vaccinations, vet visits, weight trend, incidents, and recent daily care logs.',
    },
    {
      label: 'Vaccines & med schedule',
      prompt:
        'Review all active medications, recent doses, and upcoming or overdue vaccination and care reminders in chronological order.',
    },
    {
      label: 'Vet visit prep notes',
      prompt:
        'Prepare a concise vet-visit briefing covering weight history, recent vaccinations, active medications, recent journal moods/logs, and practical questions to ask our veterinarian.',
    },
    {
      label: 'Sitter handoff brief',
      prompt:
        'Draft a sitter checklist using only recorded feeding and activity routines, active medications, and upcoming reminders. Leave contact details out and remind me to add them privately.',
    },
  ];

  const promptInput = createElement('textarea', 'ev-nimi-input');
  promptInput.rows = 3;
  promptInput.placeholder =
    'Ask for a health timeline summary, vaccination/medication reminder review, or vet-visit prep notes...';
  promptInput.setAttribute('aria-label', 'Pet Care Copilot prompt');

  const controller = createCopilotDrawerController();

  for (const preset of presetPrompts) {
    const chip = createElement('button', 'ev-nimi-chip', preset.label);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      promptInput.value = preset.prompt;
      controller.setPrompt(preset.prompt);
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
    'Generate sends the selected pets’ records and notes to your chosen model. Check notes for personal details first. AI suggestions are not veterinary advice and are never saved automatically. Review them and consult a veterinarian for clinical decisions.',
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

  let activeAbort: AbortController | null = null;
  let snapshotRequest = 0;

  const syncThemeClass = (): void => {
    panel.classList.toggle('ev-nimi-dark', isEinVaultDarkTheme());
  };

  const setNotice = (message: string | null, isError = false): void => {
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

  const syncDomFromControllerState = (): void => {
    const state = controller.getState();
    if (promptInput.value !== state.prompt) {
      promptInput.value = state.prompt;
    }
    if (state.outputText) {
      outputBox.hidden = false;
      outputBox.textContent = state.outputText;
    } else if (!activeAbort) {
      outputBox.hidden = true;
      outputBox.textContent = '';
    }
    if (state.authenticated && state.selectedPetId === null) {
      petSelect.selectedIndex = -1;
    }
    runBtn.disabled = state.selectedPetId === null || activeAbort !== null || refreshBtn.disabled;
  };

  const abortActiveRun = (): void => {
    if (activeAbort) {
      const current = activeAbort;
      activeAbort = null;
      current.abort();
    }
    cancelBtn.hidden = true;
  };

  const renderSummary = (snapshot: EinVaultLiveSnapshot): void => {
    summaryBox.replaceChildren();
    petSelect.replaceChildren();

    const state = controller.getState();
    if (!state.authenticated) {
      const signedOutOpt = createElement('option', undefined, 'Sign in to EinVault');
      signedOutOpt.value = '';
      petSelect.append(signedOutOpt);
      petSelect.disabled = true;

      summaryBox.append(
        createElement(
          'div',
          'ev-nimi-summary-empty',
          snapshot.initialized
            ? 'Sign in to your local EinVault account to view and summarize pet records.'
            : 'Complete EinVault first-time setup and sign in to view and summarize local SQLite pet records.',
        ),
      );
      return;
    }

    petSelect.disabled = state.activePetIds.length === 0;
    const activeMeds = snapshot.medications.filter((m) => m.isActive).length;
    const overdueCount = snapshot.reminders.filter((r) => r.isOverdue).length;
    const viewerLabel = snapshot.viewer
      ? `${snapshot.viewer.displayName} (${snapshot.viewer.role}) · `
      : '';
    const head = createElement(
      'div',
      'ev-nimi-summary-head',
      `${viewerLabel}Live SQLite Vault: ${snapshot.activePetCount} active pet(s) · ${snapshot.healthEvents.length} health event(s) · ${activeMeds} active med(s) · ${snapshot.reminders.length} open reminder(s)${overdueCount > 0 ? ` (${overdueCount} overdue)` : ''}`,
    );
    summaryBox.append(head);

    const allOption = createElement('option', undefined, `All active pets (${snapshot.activePetCount})`);
    allOption.value = '';
    petSelect.append(allOption);

    const activePets = snapshot.pets.filter((p) => p.isActive);
    for (const pet of activePets) {
      const opt = createElement('option', undefined, `${pet.name} (${pet.species})`);
      opt.value = pet.id;
      petSelect.append(opt);
    }

    if (state.selectedPetId !== null) petSelect.value = state.selectedPetId;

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
          snapshot.viewer?.role === 'caretaker'
            ? 'No active companions are assigned to this caretaker account yet.'
            : 'Add a companion in EinVault to summarize live health timelines, vaccines, medications, and vet prep notes.',
        ),
      );
    }
  };

  const loadSnapshot = async (): Promise<EinVaultLiveSnapshot | null> => {
    const request = ++snapshotRequest;
    refreshBtn.disabled = true;
    runBtn.disabled = true;
    summaryBox.textContent = 'Reading live pet records from EinVault SQLite...';
    try {
      const snapshot = await fetchLivePetSnapshot();
      if (request !== snapshotRequest) return null;
      const applied = controller.applySnapshot(snapshot, window.location.pathname);
      if (applied.accountChanged || applied.petChanged) {
        abortActiveRun();
        setNotice(null);
      }
      if (applied.state.activePetIds.length && applied.state.selectedPetId === null && noticeBox.hidden) {
        setNotice('Check the updated records and choose a pet or all active pets before generating.');
      }
      renderSummary(snapshot);
      return snapshot;
    } catch (error) {
      if (request !== snapshotRequest) return null;
      summaryBox.textContent =
        error instanceof Error ? error.message : 'Unable to read live EinVault SQLite database.';
      return null;
    } finally {
      if (request === snapshotRequest) {
        refreshBtn.disabled = false;
        syncDomFromControllerState();
      }
    }
  };

  if (shell) {
    bindNimiShellLifecycle(shell, {
      onTransition: (transition) => {
        const applied = controller.applyShellLifecycleAction(transition.action);
        const interrupted = transition.action !== 'keep' && activeAbort !== null;
        if (interrupted) {
          abortActiveRun();
        }
        if (applied.clearedPrivateState) {
          outputBox.hidden = true;
          outputBox.textContent = '';
          promptInput.value = '';
          if (!backdrop.hidden && transition.state.revocationLatched) {
            setNotice(
              'Nimi session access was revoked or paused. Unsaved AI preview output was cleared; your local EinVault SQLite records stay untouched.',
            );
          }
        } else if (interrupted && !backdrop.hidden) {
          setNotice(
            'Nimi connection interrupted. Your prompt draft is preserved; reconnect in Nimi Center to retry.',
          );
        }
        syncDomFromControllerState();
      },
    });
  }

  promptInput.addEventListener('input', () => {
    controller.setPrompt(promptInput.value);
  });

  petSelect.addEventListener('change', () => {
    const result = controller.selectPet(petSelect.value);
    if (result.changed) {
      abortActiveRun();
      setNotice(null);
      outputBox.hidden = true;
      outputBox.textContent = '';
    }
    syncDomFromControllerState();
  });

  const openModal = (): void => {
    syncThemeClass();
    backdrop.hidden = false;
    setNotice(null);
    void loadSnapshot();
    promptInput.focus();
  };

  const closeModal = (): void => {
    snapshotRequest += 1;
    abortActiveRun();
    backdrop.hidden = true;
    syncDomFromControllerState();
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
    abortActiveRun();
    setNotice('Generation stopped. No EinVault care records were modified.');
    syncDomFromControllerState();
  });

  runBtn.addEventListener('click', async () => {
    if (activeAbort) return;
    setNotice(null);
    // Cover the records refresh as well as the stream with the same cancellation.
    const abortController = new AbortController();
    activeAbort = abortController;
    cancelBtn.hidden = false;
    const { prompt } = controller.getState();
    const snapshot = await loadSnapshot();
    if (abortController.signal.aborted) return;
    const runToken = snapshot && controller.beginRun(snapshot);
    if (!snapshot || !runToken) {
      abortActiveRun();
      syncDomFromControllerState();
      setNotice(
        snapshot
          ? 'Choose an available pet before generating.'
          : 'Could not read live EinVault SQLite records.',
        true,
      );
      return;
    }

    outputBox.hidden = false;
    outputBox.textContent = 'Drafting read-only pet care preview via Nimi Runtime...';

    try {
      const result = await runPetCareCopilotStream({
        prompt,
        snapshot,
        selectedPetId: runToken.petId || undefined,
        signal: abortController.signal,
        onDelta: (text) => {
          if (controller.acceptDelta(runToken, text)) {
            outputBox.hidden = false;
            outputBox.textContent = text;
          }
        },
      });

      if (abortController.signal.aborted) return;
      if (result.status === 'completed') {
        if (controller.completeRun(runToken, result.text)) {
          outputBox.hidden = false;
          outputBox.textContent = result.text;
        }
      } else if (result.status === 'connection-required') {
        outputBox.hidden = true;
        outputBox.textContent = '';
        setNotice(
          'Connect to Nimi Center and configure the Pet Care Copilot model slot to generate summaries. Your local EinVault SQLite data stays untouched.',
        );
      } else if (result.status === 'canceled') {
        if (!controller.getState().outputText) {
          outputBox.hidden = true;
          outputBox.textContent = '';
        }
        setNotice('Generation stopped. No EinVault care records were modified.');
      } else {
        setNotice(result.message, true);
      }
    } catch (error) {
      if (!abortController.signal.aborted) {
        setNotice(error instanceof Error ? error.message : 'Pet Care Copilot failed.', true);
      }
    } finally {
      controller.endRun(runToken);
      if (activeAbort === abortController) {
        activeAbort = null;
        cancelBtn.hidden = true;
        syncDomFromControllerState();
      }
    }
  });
}

function boot(): void {
  if (isEmbeddedFrame()) {
    return;
  }
  const shell = initNimiShellForEinVault();
  mountPetCareCopilotDrawer(shell);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
