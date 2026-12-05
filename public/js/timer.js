import { formatMinutes, getDisciplineById } from './state.js';
import {
  computeElapsedSeconds,
  createTimerChannel,
  formatClock,
  getTargetSeconds,
  readTimerSnapshot,
  writeTimerSnapshot,
} from './timer-sync.js';

export function createTimerController(deps) {
  const bar = document.getElementById('timer-bar');
  const display = document.getElementById('timer-display');
  const targetLabel = document.getElementById('timer-target-label');
  const modeSub = document.getElementById('timer-mode-sub');
  const playPauseBtn = document.getElementById('timer-play-pause-btn');
  const logBtn = document.getElementById('timer-log-btn');
  const widgetBtn = document.getElementById('timer-widget-btn');
  const closeBtn = document.getElementById('timer-close-btn');
  const topbarTrigger = document.getElementById('open-timer-btn');
  const topbarText = document.getElementById('topbar-timer-text');

  const btnStopwatch = document.getElementById('timer-mode-stopwatch');
  const btnPomo25 = document.getElementById('timer-mode-pomo25');
  const btnPomo50 = document.getElementById('timer-mode-pomo50');

  let state = readTimerSnapshot();
  let tickIntervalId = null;

  function resolveBlockLabel(blockId = state.linkedBlockId) {
    if (!blockId) return 'Sessão livre de estudo';
    const appState = deps.getState();
    const block = appState?.blocks?.find((b) => b.id === blockId);
    if (!block) return state.linkedBlockTitle || 'Sessão livre de estudo';
    if (block.title && block.title.trim()) return block.title.trim();
    if (block.entries && block.entries[0]) {
      const disc = getDisciplineById(block.entries[0].disciplineId);
      if (disc) return disc.name;
    }
    return 'Bloco de estudo';
  }

  function syncAndBroadcast(nextState) {
    state = writeTimerSnapshot({
      ...nextState,
      linkedBlockTitle: resolveBlockLabel(nextState.linkedBlockId),
    });
    channel.post({ type: 'state', state });
    syncTicker();
    render();
  }

  function checkCompletion() {
    const targetSec = getTargetSeconds(state.mode);
    if (state.running && targetSec > 0) {
      const elapsed = computeElapsedSeconds(state);
      if (elapsed >= targetSec) {
        syncAndBroadcast({
          ...state,
          accumulatedSeconds: targetSec,
          startedAtMs: null,
          running: false,
          completedCycle: true,
        });
        deps.onNotify('Ciclo de foco concluído! Clique em "Concluir e registrar" para salvar os minutos.');
      }
    }
  }

  function syncTicker() {
    if (state.running && !tickIntervalId) {
      tickIntervalId = setInterval(() => {
        checkCompletion();
        render();
      }, 250);
    } else if (!state.running && tickIntervalId) {
      clearInterval(tickIntervalId);
      tickIntervalId = null;
    }
  }

  function render() {
    const elapsed = computeElapsedSeconds(state);
    const targetSec = getTargetSeconds(state.mode);
    const shownSec = targetSec > 0 ? Math.max(0, targetSec - elapsed) : elapsed;
    const formatted = formatClock(shownSec);

    display.textContent = formatted;
    targetLabel.textContent = resolveBlockLabel(state.linkedBlockId);
    modeSub.textContent = state.completedCycle
      ? 'Ciclo concluído!'
      : state.mode === 'stopwatch'
        ? 'Cronômetro contínuo'
        : state.mode === 'pomo25'
          ? 'Pomodoro de 25 min'
          : 'Bloco profundo de 50 min';

    playPauseBtn.textContent = state.running ? 'Pausar' : elapsed > 0 ? 'Continuar' : 'Iniciar';
    topbarTrigger.classList.toggle('is-running', state.running);
    topbarText.textContent = state.running || elapsed > 0 ? formatted : 'Cronômetro';

    btnStopwatch.classList.toggle('is-active', state.mode === 'stopwatch');
    btnPomo25.classList.toggle('is-active', state.mode === 'pomo25');
    btnPomo50.classList.toggle('is-active', state.mode === 'pomo50');

    document.title = state.running ? `${formatted} — Cronograma ANPEC` : 'Cronograma ANPEC — Planejamento de Estudos e Rotina';
  }

  const channel = createTimerChannel((msg) => {
    if (msg.type === 'state' && msg.state) {
      state = msg.state;
      syncTicker();
      render();
    } else if (msg.type === 'log-minutes' && msg.blockId && Number.isFinite(msg.minutes)) {
      deps.onLogMinutes(msg.blockId, msg.minutes);
      deps.onNotify(`${formatMinutes(msg.minutes)} registrados no bloco.`);
      if (msg.requestId) {
        channel.post({ type: 'log-ack', requestId: msg.requestId });
      }
    }
  });

  function startTimer() {
    if (state.running) return;
    const targetSec = getTargetSeconds(state.mode);
    const baseElapsed = state.completedCycle || (targetSec > 0 && state.accumulatedSeconds >= targetSec)
      ? 0
      : state.accumulatedSeconds;
    syncAndBroadcast({
      ...state,
      accumulatedSeconds: baseElapsed,
      startedAtMs: Date.now(),
      running: true,
      completedCycle: false,
    });
  }

  function pauseTimer() {
    if (!state.running) return;
    const elapsed = computeElapsedSeconds(state);
    syncAndBroadcast({
      ...state,
      accumulatedSeconds: elapsed,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });
  }

  function setMode(nextMode) {
    syncAndBroadcast({
      ...state,
      mode: nextMode,
      accumulatedSeconds: 0,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });
  }

  function openForBlock(blockId = null) {
    bar.hidden = false;
    const nextTitle = resolveBlockLabel(blockId);
    if (blockId) {
      syncAndBroadcast({
        ...state,
        linkedBlockId: blockId,
        linkedBlockTitle: nextTitle,
        accumulatedSeconds: 0,
        startedAtMs: Date.now(),
        running: true,
        completedCycle: false,
      });
    } else {
      syncAndBroadcast({
        ...state,
        linkedBlockId: null,
        linkedBlockTitle: nextTitle,
      });
    }
  }

  function openFloatingWidget() {
    syncAndBroadcast({
      ...state,
      linkedBlockTitle: resolveBlockLabel(state.linkedBlockId),
    });
    window.open(
      '/timer-widget.html',
      'anpec-timer-widget',
      'width=316,height=176,resizable=no,menubar=no,toolbar=no,location=no,status=no',
    );
  }

  playPauseBtn.addEventListener('click', () => {
    if (state.running) pauseTimer();
    else startTimer();
  });

  logBtn.addEventListener('click', () => {
    const elapsed = computeElapsedSeconds(state);
    const blockId = state.linkedBlockId;
    syncAndBroadcast({
      ...state,
      accumulatedSeconds: 0,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });

    if (elapsed > 0) {
      const minsToAdd = Math.max(1, Math.round(elapsed / 60));
      if (blockId) {
        deps.onLogMinutes(blockId, minsToAdd);
        deps.onNotify(`${formatMinutes(minsToAdd)} registrados no bloco.`);
      } else {
        deps.onNotify(`Sessão livre encerrada (${formatMinutes(minsToAdd)}).`);
      }
    }
  });

  if (widgetBtn) {
    widgetBtn.addEventListener('click', openFloatingWidget);
  }

  closeBtn.addEventListener('click', () => {
    syncAndBroadcast({
      ...state,
      linkedBlockId: null,
      linkedBlockTitle: 'Sessão livre de estudo',
      accumulatedSeconds: 0,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });
    bar.hidden = true;
  });

  btnStopwatch.addEventListener('click', () => setMode('stopwatch'));
  btnPomo25.addEventListener('click', () => setMode('pomo25'));
  btnPomo50.addEventListener('click', () => setMode('pomo50'));

  topbarTrigger.addEventListener('click', () => {
    bar.hidden = !bar.hidden;
    render();
  });

  syncTicker();
  checkCompletion();

  return {
    openForBlock,
    openFloatingWidget,
    render,
  };
}
