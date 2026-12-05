import { exportBackup, loadState, readBackupFile, scheduleSave } from './api.js';
import { getAnalyticsChartState, renderAnalyticsView } from './analytics.js';
import { createDisciplinesController } from './disciplines.js';
import { renderWeeklyGrid } from './grid.js';
import { createBlockModalController } from './modal.js';
import { createQuestionsController } from './questions.js';
import { exportReportPdf, exportReportPng } from './report-export.js';
import {
  ANPEC_DISCIPLINES,
  addDays,
  computeAnpecMetrics,
  computeEvolutionSeries,
  computeStudyTimeSlices,
  computeWeekSummary,
  createId,
  escapeHtml,
  formatMinutes,
  formatWeekRange,
  getBlockPlannedMinutes,
  getItemProgress,
  getItemRef,
  getSwatch,
  getWeekDays,
  getWeekStart,
  parseLocalDate,
  recordProgressDelta,
  setItemProgressField,
  toISODate,
} from './state.js';
import { createTimerController } from './timer.js';

let appState = null;
let currentWeekStart = getWeekStart(new Date());
let activeView = 'grid';
let filterDisciplineId = null;

// DOM refs
const sidebarEl = document.getElementById('sidebar');
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
const viewTabs = Array.from(document.querySelectorAll('.view-tab'));
const viewPanes = {
  grid: document.getElementById('view-grid'),
  disciplines: document.getElementById('view-disciplines'),
  questions: document.getElementById('view-questions'),
  analytics: document.getElementById('view-analytics'),
};

const gridContainer = document.getElementById('grid-container');
const analyticsContent = document.getElementById('analytics-content');
const analyticsWeekBadge = document.getElementById('analytics-week-badge');

const weekRangeLabel = document.getElementById('week-range-label');
const prevWeekBtn = document.getElementById('prev-week-btn');
const nextWeekBtn = document.getElementById('next-week-btn');
const todayBtn = document.getElementById('today-btn');
const copyPrevWeekBtn = document.getElementById('copy-prev-week-btn');
const newBlockBtn = document.getElementById('new-block-btn');

const sidebarDiscList = document.getElementById('sidebar-discipline-list');
const clearFilterBtn = document.getElementById('clear-filter-btn');
const hourRangeSelect = document.getElementById('hour-range-select');

const weekTotalHoursEl = document.getElementById('week-total-hours');
const weekStudyHoursEl = document.getElementById('week-study-hours');
const weekPersonalHoursEl = document.getElementById('week-personal-hours');
const balanceStudyFill = document.getElementById('balance-study-fill');
const balancePersonalFill = document.getElementById('balance-personal-fill');

const backupBtn = document.getElementById('backup-btn');
const backupDropdown = document.getElementById('backup-dropdown');
const exportBackupBtn = document.getElementById('export-backup-btn');
const importBackupBtn = document.getElementById('import-backup-btn');
const resetProgressBtn = document.getElementById('reset-progress-btn');
const importFileInput = document.getElementById('import-file-input');
const toastContainer = document.getElementById('toast-container');

const openExportReportBtn = document.getElementById('open-export-report-btn');
const exportModal = document.getElementById('export-report-modal');
const exportForm = document.getElementById('export-report-form');
const reportStudentNameInput = document.getElementById('report-student-name');
const closeExportModalBtn = document.getElementById('close-export-modal-btn');
const cancelExportModalBtn = document.getElementById('cancel-export-modal-btn');
const exportPngBtn = document.getElementById('export-png-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');

function showToast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function handleItemAction(itemId, action, { skipRender = false } = {}) {
  const ref = getItemRef(itemId);
  if (!ref) return;
  const prog = getItemProgress(appState, ref.item);
  const prevDone = prog.doneCount;
  let nextDone = prevDone;

  if (action === 'inc') {
    nextDone = Math.min(ref.item.totalCount, prog.doneCount + 1);
    setItemProgressField(appState, itemId, { doneCount: nextDone });
  } else if (action === 'dec') {
    nextDone = Math.max(0, prog.doneCount - 1);
    setItemProgressField(appState, itemId, { doneCount: nextDone });
  } else if (action === 'complete') {
    nextDone = prog.isDone ? 0 : ref.item.totalCount;
    setItemProgressField(appState, itemId, { doneCount: nextDone });
  } else if (action === 'review') {
    setItemProgressField(appState, itemId, {
      needsReview: !prog.needsReview,
    });
  }

  if (nextDone !== prevDone) {
    recordProgressDelta(appState, ref.item, nextDone - prevDone);
  }

  if (skipRender) {
    scheduleSave(appState, true);
  } else {
    commitChange();
  }
}

const disciplinesCtrl = createDisciplinesController({
  getState: () => appState,
  onItemAction: handleItemAction,
  onQuietSave: () => {
    scheduleSave(appState, false);
  },
  onMutate: () => {
    commitChange(true);
  },
});

const timerCtrl = createTimerController({
  getState: () => appState,
  onLogMinutes: (blockId, minsToAdd) => {
    const block = appState.blocks.find((b) => b.id === blockId);
    if (block) {
      block.actualMinutes = Number(block.actualMinutes || 0) + minsToAdd;
      commitChange(true);
    }
  },
  onSaveQuestionLogs: (entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    if (!Array.isArray(appState.questionLogs)) appState.questionLogs = [];
    appState.questionLogs.push(...entries);
    commitChange(true);
    showToast(
      entries.length === 1
        ? '1 questão salva no Painel.'
        : `${entries.length} questões salvas no Painel.`,
    );
  },
  onNotify: showToast,
});

const questionsCtrl = createQuestionsController({
  getState: () => appState,
  onAddQuestionLogs: (entries) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    if (!Array.isArray(appState.questionLogs)) appState.questionLogs = [];
    appState.questionLogs.push(...entries);
    commitChange(true);
    showToast(
      entries.length === 1
        ? '1 questão registrada.'
        : `${entries.length} questões registradas.`,
    );
  },
  onUpdateQuestionDifficulty: (logId, nextDifficulty) => {
    if (!Array.isArray(appState.questionLogs)) return;
    const target = appState.questionLogs.find((q) => q.id === logId);
    if (!target) return;
    target.difficulty = nextDifficulty;
    commitChange(true);
  },
  onDeleteQuestionLog: (logId) => {
    if (!Array.isArray(appState.questionLogs)) return;
    appState.questionLogs = appState.questionLogs.filter((q) => q.id !== logId);
    commitChange(true);
    showToast('Registro de questão removido.');
  },
  onLaunchWidgetSession: (sessionConfig) => {
    timerCtrl.startQuestionSession(sessionConfig);
    showToast('Sessão enviada para o Widget Flutuante.');
  },
  onNotify: showToast,
});

const blockModalCtrl = createBlockModalController({
  getState: () => appState,
  getWeekStart: () => currentWeekStart,
  onItemAction: handleItemAction,
  onSaveBlock: (payload, isEdit) => {
    if (isEdit) {
      const idx = appState.blocks.findIndex((b) => b.id === payload.id);
      if (idx !== -1) appState.blocks[idx] = payload;
    } else {
      appState.blocks.push(payload);
    }
    commitChange(true);
    showToast(isEdit ? 'Bloco atualizado.' : 'Bloco adicionado à grade.');
  },
  onDeleteBlock: (blockId) => {
    appState.blocks = appState.blocks.filter((b) => b.id !== blockId);
    commitChange(true);
    showToast('Bloco excluído.');
  },
  onStartTimerForBlock: (blockId) => {
    timerCtrl.openForBlock(blockId);
  },
});

function renderSidebar() {
  const weekDays = getWeekDays(currentWeekStart);
  const weekSet = new Set(weekDays.map((d) => d.iso));
  const weekBlocks = appState.blocks.filter((b) => weekSet.has(b.date));

  let studyMins = 0;
  let personalMins = 0;
  const discMinutes = new Map();

  for (const block of weekBlocks) {
    const mins = getBlockPlannedMinutes(block);
    if (block.kind === 'personal') {
      personalMins += mins;
    } else {
      studyMins += mins;
      const entries = Array.isArray(block.entries) ? block.entries : [];
      if (entries.length > 0) {
        const share = mins / entries.length;
        for (const e of entries) {
          discMinutes.set(e.disciplineId, (discMinutes.get(e.disciplineId) || 0) + share);
        }
      }
    }
  }

  const total = studyMins + personalMins;
  weekTotalHoursEl.textContent = formatMinutes(total);
  weekStudyHoursEl.textContent = formatMinutes(studyMins);
  weekPersonalHoursEl.textContent = formatMinutes(personalMins);

  const studyPct = total > 0 ? Math.round((studyMins / total) * 100) : 50;
  const personalPct = total > 0 ? 100 - studyPct : 50;
  balanceStudyFill.style.width = `${studyPct}%`;
  balancePersonalFill.style.width = `${personalPct}%`;

  sidebarDiscList.innerHTML = ANPEC_DISCIPLINES.map((disc) => {
    const sw = getSwatch(disc.colorKey);
    const mins = discMinutes.get(disc.id) || 0;
    const isSelected = filterDisciplineId === disc.id;
    return `
      <li>
        <button
          type="button"
          class="disc-filter-btn ${isSelected ? 'is-selected' : ''}"
          data-disc-id="${escapeHtml(disc.id)}"
        >
          <span class="disc-filter-left">
            <span class="disc-swatch" style="background:${sw.color}"></span>
            <span class="disc-filter-name">${escapeHtml(disc.name)}</span>
          </span>
          <span class="disc-filter-hours">${formatMinutes(mins)}</span>
        </button>
      </li>
    `;
  }).join('');

  clearFilterBtn.hidden = !filterDisciplineId;
  const rangeVal = `${appState.settings.startHour ?? 6}-${appState.settings.endHour ?? 23}`;
  hourRangeSelect.value = rangeVal === '0-24' ? '0-24' : '6-23';
}

function renderAll() {
  weekRangeLabel.textContent = formatWeekRange(currentWeekStart);
  renderSidebar();

  if (activeView === 'grid') {
    renderWeeklyGrid(gridContainer, {
      state: appState,
      weekStart: currentWeekStart,
      filterDisciplineId,
      onCreateRange: (date, startSlot, endSlot) => {
        blockModalCtrl.openNew({ date, startSlot, endSlot });
      },
      onEditBlock: (blockId) => {
        blockModalCtrl.openEdit(blockId);
      },
      onUpdateBlockTiming: (blockId, newDate, newStartSlot, newEndSlot) => {
        const block = appState.blocks.find((b) => b.id === blockId);
        if (!block) return;
        block.date = newDate;
        block.startSlot = newStartSlot;
        block.endSlot = newEndSlot;
        commitChange(true);
      },
      onStartTimerForBlock: (blockId) => {
        timerCtrl.openForBlock(blockId);
      },
      onItemAction: (itemId, action) => {
        handleItemAction(itemId, action, { skipRender: true });
      },
    });
  } else if (activeView === 'disciplines') {
    disciplinesCtrl.render();
  } else if (activeView === 'questions') {
    questionsCtrl.render();
  } else if (activeView === 'analytics') {
    renderAnalyticsView(analyticsContent, analyticsWeekBadge, appState, currentWeekStart, {
      onChangeStrategy: (strategy) => {
        appState.settings.strategy = strategy;
        commitChange(true);
        showToast(strategy === 'intensivo' ? 'Estratégia Intensivo ativada.' : 'Estratégia Extensivo ativada.');
      },
      onChangePace: (key, val) => {
        appState.settings[key] = val;
        commitChange(true);
      },
      onChangeDisciplineGoal: (discId, hours) => {
        if (!appState.settings.disciplineGoals) appState.settings.disciplineGoals = {};
        appState.settings.disciplineGoals[discId] = hours;
        commitChange(true);
      },
      onGoToContent: (discId, modId) => {
        setActiveView('disciplines');
        disciplinesCtrl.setDisciplineAndModule(discId, modId);
      },
      onClearReview: (itemId) => {
        setItemProgressField(appState, itemId, { needsReview: false });
        commitChange(true);
        showToast('Revisão concluída.');
      },
    });
  }
}

function commitChange(immediate = false) {
  renderAll();
  scheduleSave(appState, immediate);
}

function setActiveView(viewName) {
  activeView = viewName;
  for (const tab of viewTabs) {
    tab.classList.toggle('is-active', tab.dataset.view === viewName);
  }
  for (const [name, pane] of Object.entries(viewPanes)) {
    const active = name === viewName;
    pane.hidden = !active;
    pane.classList.toggle('is-active', active);
  }
  renderAll();
}

// Navigation & Controls
toggleSidebarBtn.addEventListener('click', () => {
  const collapsed = sidebarEl.classList.toggle('is-collapsed');
  toggleSidebarBtn.setAttribute('aria-expanded', String(!collapsed));
});

for (const tab of viewTabs) {
  tab.addEventListener('click', () => setActiveView(tab.dataset.view));
}

prevWeekBtn.addEventListener('click', () => {
  currentWeekStart = addDays(currentWeekStart, -7);
  renderAll();
});

nextWeekBtn.addEventListener('click', () => {
  currentWeekStart = addDays(currentWeekStart, 7);
  renderAll();
});

todayBtn.addEventListener('click', () => {
  currentWeekStart = getWeekStart(new Date());
  renderAll();
});

copyPrevWeekBtn.addEventListener('click', () => {
  const prevStart = addDays(currentWeekStart, -7);
  const prevSet = new Set(getWeekDays(prevStart).map((d) => d.iso));
  const prevBlocks = appState.blocks.filter((b) => prevSet.has(b.date));

  if (prevBlocks.length === 0) {
    showToast('Não há blocos na semana anterior para copiar.');
    return;
  }

  for (const b of prevBlocks) {
    const shiftedDate = toISODate(addDays(parseLocalDate(b.date), 7));
    appState.blocks.push({
      ...b,
      id: createId('blk'),
      date: shiftedDate,
      actualMinutes: 0,
      entries: Array.isArray(b.entries)
        ? b.entries.map((e) => ({ ...e, itemIds: [...(e.itemIds || [])] }))
        : [],
    });
  }

  commitChange(true);
  showToast(`${prevBlocks.length} blocos copiados da semana anterior.`);
});

newBlockBtn.addEventListener('click', () => {
  const todayIso = toISODate(new Date());
  const weekSet = new Set(getWeekDays(currentWeekStart).map((d) => d.iso));
  const defaultDate = weekSet.has(todayIso) ? todayIso : toISODate(currentWeekStart);
  blockModalCtrl.openNew({ date: defaultDate, startSlot: 36, endSlot: 40 });
});

sidebarDiscList.addEventListener('click', (e) => {
  const btn = e.target.closest('.disc-filter-btn');
  if (!btn) return;
  const discId = btn.dataset.discId;
  filterDisciplineId = filterDisciplineId === discId ? null : discId;
  if (activeView !== 'grid') setActiveView('grid');
  else renderAll();
});

clearFilterBtn.addEventListener('click', () => {
  filterDisciplineId = null;
  renderAll();
});

hourRangeSelect.addEventListener('change', () => {
  const [startHour, endHour] = hourRangeSelect.value.split('-').map(Number);
  appState.settings.startHour = startHour;
  appState.settings.endHour = endHour;
  commitChange(true);
});

// Backup dropdown
backupBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const nextHidden = !backupDropdown.hidden;
  backupDropdown.hidden = nextHidden;
  backupBtn.setAttribute('aria-expanded', String(!nextHidden));
});

document.addEventListener('click', (e) => {
  if (!backupDropdown.hidden && !e.target.closest('.backup-menu-wrap')) {
    backupDropdown.hidden = true;
    backupBtn.setAttribute('aria-expanded', 'false');
  }
});

exportBackupBtn.addEventListener('click', () => {
  backupDropdown.hidden = true;
  exportBackup(appState);
  showToast('Backup exportado em JSON.');
});

importBackupBtn.addEventListener('click', () => {
  backupDropdown.hidden = true;
  importFileInput.click();
});

resetProgressBtn.addEventListener('click', () => {
  backupDropdown.hidden = true;
  const ok = window.confirm('Zerar todo o progresso de aulas, listas e revisões da ANPEC? Os blocos da sua grade semanal serão mantidos.');
  if (!ok) return;
  appState.progress = {};
  appState.history = {};
  commitChange(true);
  showToast('Progresso ANPEC zerado.');
});

// Export Report Modal (PDF / PNG)
function openExportModal() {
  reportStudentNameInput.value = appState.settings?.studentName || '';
  exportModal.hidden = false;
  reportStudentNameInput.focus();
}

function closeExportModal() {
  exportModal.hidden = true;
}

function buildReportPayload() {
  const checkedBoxes = Array.from(exportForm.querySelectorAll('input[name="section"]:checked'));
  if (checkedBoxes.length === 0) {
    showToast('Selecione pelo menos uma métrica para exportar.');
    return null;
  }

  const sections = {
    overview: false,
    timePie: false,
    disciplineProgress: false,
    priorities: false,
    evolution: false,
    weeklyAndReview: false,
  };
  for (const cb of checkedBoxes) {
    sections[cb.value] = true;
  }

  const studentName = reportStudentNameInput.value.trim();
  if ((appState.settings?.studentName || '') !== studentName) {
    appState.settings.studentName = studentName;
    scheduleSave(appState, true);
  }

  const chartState = getAnalyticsChartState(appState, currentWeekStart);
  const metrics = computeAnpecMetrics(appState);
  const evolution = computeEvolutionSeries(appState);
  const timeData = computeStudyTimeSlices(appState, currentWeekStart, {
    scope: chartState.timeScope,
    source: chartState.timeSource,
  });
  const weekSummary = computeWeekSummary(appState, currentWeekStart);

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();

  return {
    studentName,
    generatedAtLabel: `${dd}/${mm}/${yyyy}`,
    weekLabel: formatWeekRange(currentWeekStart),
    strategyLabel: metrics.strategy === 'intensivo' ? 'Estratégia: Intensivo (Sem EB)' : 'Estratégia: Extensivo (Sem EB+)',
    metrics,
    evolution,
    timeData,
    timeScopeLabel: chartState.timeScope === 'week' ? 'Semana atual' : 'Todo o histórico',
    timeSourceLabel: chartState.timeSource === 'actual' ? 'Cronômetro' : 'Grade planejada',
    evoPhase: chartState.evoPhase,
    evoMode: chartState.evoMode,
    weekSummary,
    sections,
  };
}

openExportReportBtn?.addEventListener('click', openExportModal);
closeExportModalBtn?.addEventListener('click', closeExportModal);
cancelExportModalBtn?.addEventListener('click', closeExportModal);
exportModal?.addEventListener('click', (e) => {
  if (e.target === exportModal) closeExportModal();
});

exportPngBtn?.addEventListener('click', async () => {
  const payload = buildReportPayload();
  if (!payload) return;
  closeExportModal();
  const ok = await exportReportPng(payload);
  showToast(ok ? 'Relatório PNG baixado.' : 'Não foi possível gerar o PNG.');
});

exportPdfBtn?.addEventListener('click', () => {
  const payload = buildReportPayload();
  if (!payload) return;
  closeExportModal();
  exportReportPdf(payload);
});

importFileInput.addEventListener('change', async () => {
  const file = importFileInput.files?.[0];
  importFileInput.value = '';
  if (!file) return;
  try {
    const imported = await readBackupFile(file);
    appState = imported;
    commitChange(true);
    showToast('Backup restaurado e salvo localmente.');
  } catch (err) {
    showToast(err.message || 'Erro ao importar backup.');
  }
});

// Keyboard shortcuts
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (blockModalCtrl.isOpen()) blockModalCtrl.close();
    if (exportModal && !exportModal.hidden) closeExportModal();
    backupDropdown.hidden = true;
    return;
  }

  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (blockModalCtrl.isOpen() || (exportModal && !exportModal.hidden)) return;

  if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'T' || e.key === 't')) {
    e.preventDefault();
    timerCtrl.interruptForDifficultyRating();
    return;
  }

  if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    newBlockBtn.click();
  }
});

let stateEventSource = null;
let stateReloadInFlight = false;
let stateReloadQueued = false;

async function reloadStateFromDisk() {
  if (stateReloadInFlight) {
    stateReloadQueued = true;
    return;
  }
  stateReloadInFlight = true;
  try {
    do {
      stateReloadQueued = false;
      appState = await loadState();
      renderAll();
      timerCtrl.render();
    } while (stateReloadQueued);
  } catch (err) {
    console.error('[Pauta] Falha ao recarregar dados externos:', err);
  } finally {
    stateReloadInFlight = false;
  }
}

function connectStateEvents() {
  if (typeof EventSource !== 'function' || stateEventSource) return;
  stateEventSource = new EventSource('/api/events');
  stateEventSource.addEventListener('state-updated', () => {
    reloadStateFromDisk();
  });
  window.addEventListener('beforeunload', () => {
    stateEventSource?.close();
    stateEventSource = null;
  });
}

// Boot
async function init() {
  try {
    appState = await loadState();
    renderAll();
    timerCtrl.render();
    connectStateEvents();
  } catch (err) {
    console.error('[Pauta] Falha ao iniciar:', err);
    gridContainer.innerHTML = `<div class="empty-state">Não foi possível carregar os dados locais: ${escapeHtml(err.message)}</div>`;
  }
}

init();
