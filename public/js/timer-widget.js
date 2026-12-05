import {
  computeElapsedSeconds,
  createTimerChannel,
  formatClock,
  getTargetSeconds,
  readTimerSnapshot,
  writeTimerSnapshot,
} from './timer-sync.js';

const shellEl = document.getElementById('widget-shell');
const targetLabelEl = document.getElementById('widget-target-label');
const displayEl = document.getElementById('widget-display');
const statusLineEl = document.getElementById('widget-status-line');

const playPauseBtn = document.getElementById('widget-play-pause-btn');
const logBtn = document.getElementById('widget-log-btn');
const resetBtn = document.getElementById('widget-reset-btn');
const openMainBtn = document.getElementById('widget-open-main-btn');
const closeBtn = document.getElementById('widget-close-btn');

const btnStopwatch = document.getElementById('widget-mode-stopwatch');
const btnPomo25 = document.getElementById('widget-mode-pomo25');
const btnPomo50 = document.getElementById('widget-mode-pomo50');

let state = readTimerSnapshot();
let statusNotice = '';
let noticeTimeout = null;
const pendingAcks = new Map();

function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(587.33, ctx.currentTime + 0.35);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.46);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    // ignore audio restrictions
  }
}

function showTemporaryNotice(message) {
  statusNotice = message;
  if (noticeTimeout) clearTimeout(noticeTimeout);
  render();
  noticeTimeout = setTimeout(() => {
    statusNotice = '';
    render();
  }, 3000);
}

function formatMinutesLabel(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function defaultModeSubtext() {
  if (state.completedCycle) return 'Ciclo concluído! Clique em Registrar.';
  if (state.mode === 'pomo25') return 'Pomodoro de 25 min';
  if (state.mode === 'pomo50') return 'Bloco profundo de 50 min';
  return 'Cronômetro contínuo';
}

function syncAndBroadcast(nextState) {
  state = writeTimerSnapshot(nextState);
  channel.post({ type: 'state', state });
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
      playChime();
    }
  }
}

function render() {
  const elapsed = computeElapsedSeconds(state);
  const targetSec = getTargetSeconds(state.mode);
  const shownSec = targetSec > 0 ? Math.max(0, targetSec - elapsed) : elapsed;
  const formatted = formatClock(shownSec);

  displayEl.textContent = formatted;
  targetLabelEl.textContent = state.linkedBlockTitle || 'Sessão livre de estudo';
  targetLabelEl.title = targetLabelEl.textContent;
  statusLineEl.textContent = statusNotice || defaultModeSubtext();

  shellEl.classList.toggle('is-running', state.running);
  playPauseBtn.textContent = state.running ? 'Pausar' : elapsed > 0 ? 'Continuar' : 'Iniciar';

  btnStopwatch.classList.toggle('is-active', state.mode === 'stopwatch');
  btnPomo25.classList.toggle('is-active', state.mode === 'pomo25');
  btnPomo50.classList.toggle('is-active', state.mode === 'pomo50');

  document.title = state.running ? `${formatted} — Cronômetro ANPEC` : 'Cronômetro ANPEC';
}

const channel = createTimerChannel((msg) => {
  if (msg.type === 'state' && msg.state) {
    state = msg.state;
    render();
  } else if (msg.type === 'log-ack' && msg.requestId) {
    const resolveAck = pendingAcks.get(msg.requestId);
    if (resolveAck) {
      pendingAcks.delete(msg.requestId);
      resolveAck(true);
    }
  }
});

async function persistMinutesFallback(blockId, minutes) {
  const getRes = await fetch('/api/state', {
    cache: 'no-store',
    headers: { 'X-Pauta-Request': '1' },
  });
  if (!getRes.ok) throw new Error(`HTTP ${getRes.status}`);
  const appData = await getRes.json();
  const block = Array.isArray(appData.blocks) ? appData.blocks.find((b) => b.id === blockId) : null;
  if (!block) return false;
  block.actualMinutes = Math.max(0, Number(block.actualMinutes || 0)) + minutes;
  const putRes = await fetch('/api/state', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Pauta-Request': '1',
    },
    body: JSON.stringify(appData),
  });
  if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);
  return true;
}

function sendLogToMainWindow(blockId, minutes) {
  return new Promise((resolve) => {
    const requestId = `log-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const timer = setTimeout(() => {
      pendingAcks.delete(requestId);
      resolve(false);
    }, 400);
    pendingAcks.set(requestId, () => {
      clearTimeout(timer);
      resolve(true);
    });
    channel.post({ type: 'log-minutes', blockId, minutes, requestId });
  });
}

playPauseBtn.addEventListener('click', () => {
  if (state.running) {
    const elapsed = computeElapsedSeconds(state);
    syncAndBroadcast({
      ...state,
      accumulatedSeconds: elapsed,
      startedAtMs: null,
      running: false,
      completedCycle: false,
    });
    return;
  }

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
});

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

btnStopwatch.addEventListener('click', () => setMode('stopwatch'));
btnPomo25.addEventListener('click', () => setMode('pomo25'));
btnPomo50.addEventListener('click', () => setMode('pomo50'));

resetBtn.addEventListener('click', () => {
  syncAndBroadcast({
    ...state,
    accumulatedSeconds: 0,
    startedAtMs: null,
    running: false,
    completedCycle: false,
  });
  showTemporaryNotice('Cronômetro zerado.');
});

logBtn.addEventListener('click', async () => {
  const elapsed = computeElapsedSeconds(state);
  const blockId = state.linkedBlockId;
  syncAndBroadcast({
    ...state,
    accumulatedSeconds: 0,
    startedAtMs: null,
    running: false,
    completedCycle: false,
  });

  if (elapsed <= 0) {
    showTemporaryNotice('Inicie uma sessão antes de registrar.');
    return;
  }

  const minsToAdd = Math.max(1, Math.round(elapsed / 60));
  if (blockId) {
    const acked = await sendLogToMainWindow(blockId, minsToAdd);
    if (!acked) {
      try {
        const updated = await persistMinutesFallback(blockId, minsToAdd);
        showTemporaryNotice(
          updated
            ? `${formatMinutesLabel(minsToAdd)} salvos no bloco.`
            : 'Bloco não encontrado para registro.',
        );
        return;
      } catch {
        showTemporaryNotice('Erro ao salvar minutos no bloco.');
        return;
      }
    }
    showTemporaryNotice(`${formatMinutesLabel(minsToAdd)} registrados no bloco.`);
  } else {
    showTemporaryNotice(`Sessão livre encerrada (${formatMinutesLabel(minsToAdd)}).`);
  }
});

openMainBtn.addEventListener('click', () => {
  if (window.opener && !window.opener.closed) {
    try {
      window.opener.focus();
      return;
    } catch {
      // fall through to window.open
    }
  }
  window.open('/', 'anpec-main-focus');
});

closeBtn.addEventListener('click', () => {
  window.close();
});

setInterval(() => {
  checkCompletion();
  render();
}, 250);

checkCompletion();
render();
