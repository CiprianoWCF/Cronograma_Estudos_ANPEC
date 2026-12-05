import { ANPEC_DISCIPLINES, getDisciplineById } from './anpec-catalog.js';
import { escapeHtml, toISODate } from './state.js';
import {
  computeElapsedSeconds,
  createTimerChannel,
  formatClock,
  getTargetSeconds,
  parseQuestionRefs,
  readTimerSnapshot,
  writeTimerSnapshot,
} from './timer-sync.js';

const shellEl = document.getElementById('widget-shell');
const targetLabelEl = document.getElementById('widget-target-label');
const displayEl = document.getElementById('widget-display');
const statusLineEl = document.getElementById('widget-status-line');

const togglePanelBtn = document.getElementById('widget-toggle-panel-btn');
const questionsPanel = document.getElementById('widget-questions-panel');
const playPauseBtn = document.getElementById('widget-play-pause-btn');
const logBtn = document.getElementById('widget-log-btn');
const resetBtn = document.getElementById('widget-reset-btn');
const openMainBtn = document.getElementById('widget-open-main-btn');
const closeBtn = document.getElementById('widget-close-btn');

const btnStopwatch = document.getElementById('widget-mode-stopwatch');
const btnPomo25 = document.getElementById('widget-mode-pomo25');
const btnPomo50 = document.getElementById('widget-mode-pomo50');

const wqDiscSelect = document.getElementById('wq-disc');
const wqModSelect = document.getElementById('wq-mod');
const wqPhaseAprendendoBtn = document.getElementById('wq-phase-aprendendo');
const wqPhasePraticandoBtn = document.getElementById('wq-phase-praticando');
const wqAddForm = document.getElementById('wq-add-form');
const wqInput = document.getElementById('wq-input');
const wqListEl = document.getElementById('wq-list');
const wqSaveBtn = document.getElementById('wq-save-btn');

let state = readTimerSnapshot();
let statusNotice = '';
let noticeTimeout = null;
const pendingAcks = new Map();
let lastRenderedSessionKey = '';

function createSafeId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}-${hex}`;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}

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
  renderClockOnly();
  noticeTimeout = setTimeout(() => {
    statusNotice = '';
    renderClockOnly();
  }, 3500);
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
  if (state.completedCycle) return 'Ciclo concluído! Classifique ou clique em Registrar.';
  if (state.mode === 'pomo25') return 'Pomodoro de 25 min';
  if (state.mode === 'pomo50') return 'Bloco profundo de 50 min';
  return 'Cronômetro contínuo';
}

function syncAndBroadcast(nextState) {
  state = writeTimerSnapshot(nextState);
  channel.post({ type: 'state', state });
  renderAll();
}

function applyWindowHash(expanded) {
  const targetHash = expanded ? '#expanded' : '#compact';
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash;
  }
}

function setExpanded(expanded) {
  applyWindowHash(expanded);
  syncAndBroadcast({
    ...state,
    widgetExpanded: expanded,
  });
}

function triggerInterruptMode() {
  const elapsed = computeElapsedSeconds(state);
  applyWindowHash(true);
  syncAndBroadcast({
    ...state,
    accumulatedSeconds: state.running ? elapsed : state.accumulatedSeconds,
    startedAtMs: null,
    running: false,
    completedCycle: false,
    widgetExpanded: true,
  });
  showTemporaryNotice('Cronômetro pausado — classifique a dificuldade das questões.');

  requestAnimationFrame(() => {
    const firstUnratedBtn = wqListEl.querySelector('.wq-item:not(.is-rated) .wq-diff-btn');
    if (firstUnratedBtn) {
      firstUnratedBtn.focus();
    } else if (wqInput) {
      wqInput.focus();
    }
  });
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

function renderQuestionsPanel() {
  const session = state.studySession;
  const serialized = JSON.stringify(session);
  if (serialized === lastRenderedSessionKey) return;
  lastRenderedSessionKey = serialized;

  const disc = getDisciplineById(session.disciplineId) || ANPEC_DISCIPLINES[0];
  if (wqDiscSelect.options.length !== ANPEC_DISCIPLINES.length) {
    wqDiscSelect.innerHTML = ANPEC_DISCIPLINES.map(
      (d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`,
    ).join('');
  }
  wqDiscSelect.value = disc.id;

  wqModSelect.innerHTML = disc.modules
    .map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
    .join('');
  wqModSelect.value = session.moduleId;

  wqPhaseAprendendoBtn.classList.toggle('is-active', session.phase === 'aprendendo');
  wqPhasePraticandoBtn.classList.toggle('is-active', session.phase === 'praticando');

  if (!session.questions.length) {
    wqListEl.innerHTML = '<div class="wq-empty">Adicione as questões que está fazendo (ex: ANPEC 2024/Q01)</div>';
    return;
  }

  wqListEl.innerHTML = session.questions
    .map((q) => {
      const ratedCls = q.difficulty ? 'is-rated' : '';
      return `
        <div class="wq-item ${ratedCls}" data-wq-id="${escapeHtml(q.id)}">
          <span class="wq-item-ref" title="${escapeHtml(q.ref)}">${escapeHtml(q.ref)}</span>
          <div class="wq-item-actions">
            <button type="button" class="wq-diff-btn is-facil ${q.difficulty === 'facil' ? 'is-active' : ''}" data-wq-diff="facil">Fácil</button>
            <button type="button" class="wq-diff-btn is-media ${q.difficulty === 'media' ? 'is-active' : ''}" data-wq-diff="media">Média</button>
            <button type="button" class="wq-diff-btn is-dificil ${q.difficulty === 'dificil' ? 'is-active' : ''}" data-wq-diff="dificil">Difícil</button>
            <button type="button" class="wq-remove-btn" data-wq-remove="1" title="Remover" aria-label="Remover">×</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderClockOnly() {
  const elapsed = computeElapsedSeconds(state);
  const targetSec = getTargetSeconds(state.mode);
  const shownSec = targetSec > 0 ? Math.max(0, targetSec - elapsed) : elapsed;
  const formatted = formatClock(shownSec);

  displayEl.textContent = formatted;
  targetLabelEl.textContent = state.linkedBlockTitle || 'Sessão livre de estudo';
  targetLabelEl.title = targetLabelEl.textContent;
  statusLineEl.textContent = statusNotice || defaultModeSubtext();

  const expanded = Boolean(state.widgetExpanded);
  shellEl.classList.toggle('is-running', state.running);
  shellEl.classList.toggle('is-expanded', expanded);
  questionsPanel.hidden = !expanded;

  const qCount = state.studySession?.questions?.length || 0;
  togglePanelBtn.setAttribute('aria-expanded', String(expanded));
  togglePanelBtn.textContent = expanded
    ? 'Ocultar ▴'
    : qCount > 0
      ? `Questões (${qCount}) ▾`
      : 'Questões ▾';

  playPauseBtn.textContent = state.running ? 'Pausar' : elapsed > 0 ? 'Continuar' : 'Iniciar';

  btnStopwatch.classList.toggle('is-active', state.mode === 'stopwatch');
  btnPomo25.classList.toggle('is-active', state.mode === 'pomo25');
  btnPomo50.classList.toggle('is-active', state.mode === 'pomo50');

  document.title = state.running ? `${formatted} — Cronômetro ANPEC` : 'Cronômetro ANPEC';
}

function renderAll() {
  renderClockOnly();
  renderQuestionsPanel();
}

const channel = createTimerChannel((msg) => {
  if (msg.type === 'state' && msg.state) {
    state = msg.state;
    renderAll();
  } else if (msg.type === 'log-ack' && msg.requestId) {
    const resolveAck = pendingAcks.get(msg.requestId);
    if (resolveAck) {
      pendingAcks.delete(msg.requestId);
      resolveAck(true);
    }
  } else if (msg.type === 'save-questions-ack' && msg.requestId) {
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

async function persistQuestionsFallback(entries) {
  const getRes = await fetch('/api/state', {
    cache: 'no-store',
    headers: { 'X-Pauta-Request': '1' },
  });
  if (!getRes.ok) throw new Error(`HTTP ${getRes.status}`);
  const appData = await getRes.json();
  if (!Array.isArray(appData.questionLogs)) appData.questionLogs = [];
  appData.questionLogs.push(...entries);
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

function sendWithAck(type, payload) {
  return new Promise((resolve) => {
    const requestId = createSafeId('req');
    const timer = setTimeout(() => {
      pendingAcks.delete(requestId);
      resolve(false);
    }, 450);
    pendingAcks.set(requestId, () => {
      clearTimeout(timer);
      resolve(true);
    });
    channel.post({ type, ...payload, requestId });
  });
}

function addQuestionsFromInput() {
  const refs = parseQuestionRefs(wqInput.value);
  if (refs.length === 0) return false;
  const existing = state.studySession.questions || [];
  const nextQuestions = [...existing];
  for (const ref of refs) {
    if (!nextQuestions.some((q) => q.ref.toLowerCase() === ref.toLowerCase())) {
      nextQuestions.push({ id: createSafeId('sq'), ref, difficulty: null });
    }
  }
  wqInput.value = '';
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      questions: nextQuestions,
    },
  });
  return true;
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
    const acked = await sendWithAck('log-minutes', { blockId, minutes: minsToAdd });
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

togglePanelBtn.addEventListener('click', () => {
  setExpanded(!state.widgetExpanded);
});

wqDiscSelect.addEventListener('change', () => {
  const disc = getDisciplineById(wqDiscSelect.value) || ANPEC_DISCIPLINES[0];
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      disciplineId: disc.id,
      moduleId: disc.modules[0].id,
    },
  });
});

wqModSelect.addEventListener('change', () => {
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      moduleId: wqModSelect.value,
    },
  });
});

wqPhaseAprendendoBtn.addEventListener('click', () => {
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      phase: 'aprendendo',
    },
  });
});

wqPhasePraticandoBtn.addEventListener('click', () => {
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      phase: 'praticando',
    },
  });
});

wqAddForm.addEventListener('submit', (e) => {
  e.preventDefault();
  addQuestionsFromInput();
});

wqListEl.addEventListener('click', (e) => {
  const row = e.target.closest('[data-wq-id]');
  if (!row) return;
  const qId = row.dataset.wqId;

  const diffBtn = e.target.closest('[data-wq-diff]');
  if (diffBtn) {
    const nextDiff = diffBtn.dataset.wqDiff;
    const nextQuestions = state.studySession.questions.map((q) =>
      q.id === qId ? { ...q, difficulty: nextDiff } : q,
    );
    syncAndBroadcast({
      ...state,
      studySession: {
        ...state.studySession,
        questions: nextQuestions,
      },
    });
    return;
  }

  if (e.target.closest('[data-wq-remove]')) {
    const nextQuestions = state.studySession.questions.filter((q) => q.id !== qId);
    syncAndBroadcast({
      ...state,
      studySession: {
        ...state.studySession,
        questions: nextQuestions,
      },
    });
  }
});

wqSaveBtn.addEventListener('click', async () => {
  if (wqInput.value.trim()) {
    addQuestionsFromInput();
  }

  const questions = state.studySession.questions || [];
  if (questions.length === 0) {
    showTemporaryNotice('Adicione uma questão antes de salvar.');
    wqInput.focus();
    return;
  }

  const rated = questions.filter((q) => q.difficulty === 'facil' || q.difficulty === 'media' || q.difficulty === 'dificil');
  if (rated.length === 0) {
    showTemporaryNotice('Classifique as questões (Fácil, Média ou Difícil).');
    const firstBtn = wqListEl.querySelector('.wq-diff-btn');
    if (firstBtn) firstBtn.focus();
    return;
  }

  const elapsed = computeElapsedSeconds(state);
  const perQuestionSec = Math.min(86400, Math.round(elapsed / rated.length));
  const todayIso = toISODate(new Date());
  const { disciplineId, moduleId, phase } = state.studySession;

  const entries = rated.map((q) => ({
    id: createSafeId('qlog'),
    date: todayIso,
    disciplineId,
    moduleId,
    phase,
    questionRef: q.ref,
    difficulty: q.difficulty,
    elapsedSeconds: perQuestionSec,
  }));

  const acked = await sendWithAck('save-questions', { entries });
  if (!acked) {
    try {
      await persistQuestionsFallback(entries);
    } catch {
      showTemporaryNotice('Erro ao salvar questões no Painel.');
      return;
    }
  }

  const savedIds = new Set(rated.map((q) => q.id));
  const remaining = questions.filter((q) => !savedIds.has(q.id));
  syncAndBroadcast({
    ...state,
    studySession: {
      ...state.studySession,
      questions: remaining,
    },
  });

  showTemporaryNotice(
    entries.length === 1
      ? '1 questão salva no Painel!'
      : `${entries.length} questões salvas no Painel!`,
  );
});

openMainBtn.addEventListener('click', () => {
  if (window.opener && !window.opener.closed) {
    try {
      window.opener.focus();
      return;
    } catch {
      // fall through
    }
  }
  window.open('/', 'anpec-main-focus');
});

closeBtn.addEventListener('click', () => {
  window.close();
});

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'T' || e.key === 't')) {
    e.preventDefault();
    triggerInterruptMode();
  }
});

function handleRouteHash() {
  if (window.location.hash === '#interrupt') {
    triggerInterruptMode();
  } else if (window.location.hash === '#expanded' && !state.widgetExpanded) {
    syncAndBroadcast({ ...state, widgetExpanded: true });
  } else if (window.location.hash === '#compact' && state.widgetExpanded) {
    syncAndBroadcast({ ...state, widgetExpanded: false });
  }
}

window.addEventListener('hashchange', handleRouteHash);

// Initialize hash / interrupt on startup
if (window.location.hash === '#interrupt') {
  triggerInterruptMode();
} else if (window.location.hash === '#expanded') {
  syncAndBroadcast({ ...state, widgetExpanded: true });
} else if (window.location.hash === '#compact') {
  syncAndBroadcast({ ...state, widgetExpanded: false });
} else {
  applyWindowHash(Boolean(state.widgetExpanded));
}

setInterval(() => {
  checkCompletion();
  renderClockOnly();
}, 250);

checkCompletion();
renderAll();
