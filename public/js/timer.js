import { escapeHtml, getDisciplineById, slotToTime, toISODate } from './state.js';
import {
  computeElapsedSeconds,
  createTimerChannel,
  formatClock,
  getTargetSeconds,
  normalizeTimerState,
  readTimerSnapshot,
  writeTimerSnapshot,
} from './timer-sync.js';

export function createTimerController(deps) {
  const triggerBtn = document.getElementById('timer-trigger-btn');
  const triggerText = document.getElementById('timer-trigger-text');
  const timerBar = document.getElementById('timer-bar');
  const targetLabel = document.getElementById('timer-target-label');
  const modeSub = document.getElementById('timer-mode-sub');
  const displayEl = document.getElementById('timer-display');
  const playPauseBtn = document.getElementById('timer-play-pause-btn');
  const resetBtn = document.getElementById('timer-reset-btn');
  const freeTargetSelect = document.getElementById('timer-free-target');
  const logBtn = document.getElementById('timer-log-btn');
  const closeBtn = document.getElementById('timer-close-btn');
  const modeBtns = Array.from(timerBar.querySelectorAll('.mode-chip'));
  let lastFreeTargetSignature = '';

  let state = readTimerSnapshot();
  let intervalId = null;

  const channel = createTimerChannel((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'state' && msg.state) {
      const incoming = normalizeTimerState(msg.state);
      if (incoming.updatedAt >= (state.updatedAt || 0)) {
        state = incoming;
        syncTickLoop();
        render();
      }
    } else if (msg.type === 'log-minutes') {
      const mins = Math.max(0, Math.round(Number(msg.minutes || 0)));
      if (msg.blockId && mins > 0) {
        deps.onLogMinutes(msg.blockId, mins);
        deps.onNotify(`+${mins} min registrados no bloco.`);
      }
    }
  });

  function persistAndBroadcast(next) {
    state = writeTimerSnapshot(next);
    channel.post({ type: 'state', state });
  }

  function getBlockTitle(block) {
    if (!block) return 'Sessão livre de estudo';
    if (block.title && block.title.trim()) return block.title.trim();
    if (block.kind === 'personal') return block.category || 'Agenda pessoal';
    const names = (block.entries || [])
      .map((e) => getDisciplineById(e.disciplineId)?.name)
      .filter(Boolean);
    return names.length > 0 ? names.join(' + ') : 'Sessão de estudo';
  }

  function getElapsedSeconds() {
    return computeElapsedSeconds(state);
  }

  function formatDisplay() {
    const elapsed = getElapsedSeconds();
    const target = getTargetSeconds(state.mode);
    if (target > 0) {
      return formatClock(Math.max(0, target - elapsed));
    }
    return formatClock(elapsed);
  }

  function render() {
    const appState = deps.getState();
    const linkedBlock = state.linkedBlockId
      ? appState?.blocks?.find((b) => b.id === state.linkedBlockId)
      : null;

    if (linkedBlock) {
      const resolvedTitle = getBlockTitle(linkedBlock);
      if (resolvedTitle !== state.linkedBlockTitle) {
        state = { ...state, linkedBlockTitle: resolvedTitle };
      }
    }

    targetLabel.textContent = state.linkedBlockTitle || 'Sessão livre de estudo';
    if (state.mode === 'stopwatch') {
      modeSub.textContent = state.running ? 'Cronômetro em andamento' : 'Cronômetro livre';
    } else {
      const mins = state.mode === 'pomo25' ? 25 : 50;
      modeSub.textContent = state.running ? `Pomodoro ${mins} min em foco` : `Pomodoro ${mins} min`;
    }

    const clockStr = formatDisplay();
    displayEl.textContent = clockStr;
    playPauseBtn.textContent = state.running ? 'Pausar' : 'Iniciar';

    for (const btn of modeBtns) {
      btn.classList.toggle('is-active', btn.dataset.mode === state.mode);
    }

    const elapsed = getElapsedSeconds();
    const isFreeSession = !state.linkedBlockId;
    const canLog = elapsed >= 60;
    logBtn.hidden = !canLog;
    logBtn.textContent = isFreeSession ? 'Salvar na grade' : 'Registrar tempo';

    if (freeTargetSelect) {
      const showPicker = isFreeSession && canLog;
      freeTargetSelect.hidden = !showPicker;
      if (showPicker) {
        const todayIso = toISODate(new Date());
        const todayStudyBlocks = (appState?.blocks || [])
          .filter((b) => b.date === todayIso && b.kind !== 'personal')
          .sort((a, b) => a.startSlot - b.startSlot);
        const sig = todayStudyBlocks.map((b) => `${b.id}:${b.startSlot}:${b.title || ''}`).join('|');
        if (sig !== lastFreeTargetSignature) {
          const prevVal = freeTargetSelect.value || '__new__';
          lastFreeTargetSignature = sig;
          freeTargetSelect.innerHTML = [
            '<option value="__new__">Novo bloco hoje</option>',
            ...todayStudyBlocks.map(
              (b) =>
                `<option value="${escapeHtml(b.id)}">${slotToTime(b.startSlot)} · ${escapeHtml(getBlockTitle(b))}</option>`,
            ),
          ].join('');
          if (todayStudyBlocks.some((b) => b.id === prevVal)) {
            freeTargetSelect.value = prevVal;
          } else {
            freeTargetSelect.value = '__new__';
          }
        }
      }
    }

    triggerBtn.classList.toggle('is-running', state.running);
    triggerText.textContent = state.running || elapsed > 0 ? clockStr : 'Cronômetro';
  }

  function stopLoop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function syncTickLoop() {
    if (state.running && !intervalId) {
      intervalId = setInterval(() => {
        const elapsed = getElapsedSeconds();
        const target = getTargetSeconds(state.mode);
        if (target > 0 && elapsed >= target) {
          stopLoop();
          persistAndBroadcast({
            ...state,
            accumulatedSeconds: target,
            startedAtMs: null,
            running: false,
            completedCycle: true,
          });
          deps.onNotify('Ciclo Pomodoro concluído.');
          render();
          return;
        }
        render();
      }, 1000);
    } else if (!state.running && intervalId) {
      stopLoop();
    }
  }

  function start() {
    if (state.running) return;
    const target = getTargetSeconds(state.mode);
    const resetAcc = target > 0 && state.accumulatedSeconds >= target ? 0 : state.accumulatedSeconds;
    persistAndBroadcast({
      ...state,
      accumulatedSeconds: resetAcc,
      startedAtMs: Date.now(),
      running: true,
      completedCycle: false,
    });
    syncTickLoop();
    render();
  }

  function pause() {
    if (!state.running) return;
    const elapsed = getElapsedSeconds();
    stopLoop();
    persistAndBroadcast({
      ...state,
      accumulatedSeconds: elapsed,
      startedAtMs: null,
      running: false,
    });
    render();
  }

  function reset() {
    stopLoop();
    persistAndBroadcast({
      ...state,
      accumulatedSeconds: 0,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });
    render();
  }

  function logElapsedToBlock() {
    const elapsed = getElapsedSeconds();
    if (elapsed < 60) return;
    const mins = Math.max(1, Math.round(elapsed / 60));
    if (state.linkedBlockId) {
      deps.onLogMinutes(state.linkedBlockId, mins);
      reset();
      deps.onNotify(`+${mins} min registrados no bloco.`);
      return;
    }
    const chosenTarget = freeTargetSelect?.value || '__new__';
    if (typeof deps.onLogFreeSession === 'function') {
      deps.onLogFreeSession(mins, chosenTarget === '__new__' ? null : chosenTarget);
      reset();
    }
  }

  function openForBlock(blockId) {
    const appState = deps.getState();
    const block = appState?.blocks?.find((b) => b.id === blockId) || null;
    if (state.linkedBlockId !== blockId) {
      stopLoop();
      persistAndBroadcast({
        ...state,
        linkedBlockId: block ? block.id : null,
        linkedBlockTitle: getBlockTitle(block),
        accumulatedSeconds: 0,
        startedAtMs: null,
        running: false,
        completedCycle: false,
      });
    }
    timerBar.hidden = false;
    render();
  }

  triggerBtn.addEventListener('click', () => {
    timerBar.hidden = !timerBar.hidden;
    render();
  });

  playPauseBtn.addEventListener('click', () => {
    if (state.running) pause();
    else start();
  });

  resetBtn.addEventListener('click', reset);
  logBtn.addEventListener('click', logElapsedToBlock);

  closeBtn.addEventListener('click', () => {
    timerBar.hidden = true;
  });

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      if (nextMode === state.mode) return;
      stopLoop();
      persistAndBroadcast({
        ...state,
        mode: nextMode,
        accumulatedSeconds: 0,
        startedAtMs: null,
        running: false,
        completedCycle: false,
      });
      render();
    });
  }

  syncTickLoop();

  return {
    openForBlock,
    render,
  };
}
