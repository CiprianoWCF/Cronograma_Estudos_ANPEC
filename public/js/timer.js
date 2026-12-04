import { formatMinutes, getDisciplineById } from './state.js';

export function createTimerController(deps) {
  const bar = document.getElementById('timer-bar');
  const display = document.getElementById('timer-display');
  const targetLabel = document.getElementById('timer-target-label');
  const modeSub = document.getElementById('timer-mode-sub');
  const playPauseBtn = document.getElementById('timer-play-pause-btn');
  const logBtn = document.getElementById('timer-log-btn');
  const closeBtn = document.getElementById('timer-close-btn');
  const topbarTrigger = document.getElementById('open-timer-btn');
  const topbarText = document.getElementById('topbar-timer-text');

  const btnStopwatch = document.getElementById('timer-mode-stopwatch');
  const btnPomo25 = document.getElementById('timer-mode-pomo25');
  const btnPomo50 = document.getElementById('timer-mode-pomo50');

  let mode = 'stopwatch'; // 'stopwatch' | 'pomo25' | 'pomo50'
  let linkedBlockId = null;
  let elapsedSeconds = 0;
  let running = false;
  let intervalId = null;

  function getTargetSeconds() {
    if (mode === 'pomo25') return 25 * 60;
    if (mode === 'pomo50') return 50 * 60;
    return 0;
  }

  function formatClock(totalSec) {
    const s = Math.max(0, totalSec);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function resolveBlockLabel() {
    if (!linkedBlockId) return 'Sessão livre de estudo';
    const state = deps.getState();
    const block = state.blocks.find((b) => b.id === linkedBlockId);
    if (!block) return 'Sessão livre de estudo';
    if (block.title && block.title.trim()) return block.title.trim();
    if (block.entries && block.entries[0]) {
      const disc = getDisciplineById(block.entries[0].disciplineId);
      if (disc) return disc.name;
    }
    return 'Bloco de estudo';
  }

  function render() {
    const targetSec = getTargetSeconds();
    const shownSec = targetSec > 0 ? Math.max(0, targetSec - elapsedSeconds) : elapsedSeconds;
    const formatted = formatClock(shownSec);

    display.textContent = formatted;
    targetLabel.textContent = resolveBlockLabel();
    modeSub.textContent =
      mode === 'stopwatch'
        ? 'Cronômetro contínuo'
        : mode === 'pomo25'
          ? 'Pomodoro de 25 min'
          : 'Bloco profundo de 50 min';

    playPauseBtn.textContent = running ? 'Pausar' : elapsedSeconds > 0 ? 'Continuar' : 'Iniciar';
    topbarTrigger.classList.toggle('is-running', running);
    topbarText.textContent = running || elapsedSeconds > 0 ? formatted : 'Cronômetro';

    btnStopwatch.classList.toggle('is-active', mode === 'stopwatch');
    btnPomo25.classList.toggle('is-active', mode === 'pomo25');
    btnPomo50.classList.toggle('is-active', mode === 'pomo50');

    document.title = running ? `${formatted} — Cronograma ANPEC` : 'Cronograma ANPEC — Planejamento de Estudos e Rotina';
  }

  function stopInterval() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    running = false;
  }

  function startInterval() {
    if (running) return;
    running = true;
    intervalId = setInterval(() => {
      elapsedSeconds += 1;
      const targetSec = getTargetSeconds();
      if (targetSec > 0 && elapsedSeconds >= targetSec) {
        stopInterval();
        deps.onNotify('Ciclo de foco concluído! Clique em "Concluir e registrar" para salvar os minutos.');
      }
      render();
    }, 1000);
    render();
  }

  function setMode(nextMode) {
    stopInterval();
    mode = nextMode;
    elapsedSeconds = 0;
    render();
  }

  function openForBlock(blockId = null) {
    linkedBlockId = blockId;
    bar.hidden = false;
    render();
    if (blockId) {
      startInterval();
    }
  }

  playPauseBtn.addEventListener('click', () => {
    if (running) {
      stopInterval();
      render();
    } else {
      startInterval();
    }
  });

  logBtn.addEventListener('click', () => {
    stopInterval();
    const minsToAdd = Math.max(1, Math.round(elapsedSeconds / 60));
    if (linkedBlockId && elapsedSeconds > 0) {
      deps.onLogMinutes(linkedBlockId, minsToAdd);
      deps.onNotify(`${formatMinutes(minsToAdd)} registrados no bloco.`);
    } else if (elapsedSeconds > 0) {
      deps.onNotify(`Sessão livre encerrada (${formatMinutes(minsToAdd)}).`);
    }
    elapsedSeconds = 0;
    render();
  });

  closeBtn.addEventListener('click', () => {
    stopInterval();
    elapsedSeconds = 0;
    linkedBlockId = null;
    bar.hidden = true;
    render();
  });

  btnStopwatch.addEventListener('click', () => setMode('stopwatch'));
  btnPomo25.addEventListener('click', () => setMode('pomo25'));
  btnPomo50.addEventListener('click', () => setMode('pomo50'));

  topbarTrigger.addEventListener('click', () => {
    bar.hidden = !bar.hidden;
    render();
  });

  return {
    openForBlock,
    render,
  };
}
