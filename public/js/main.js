import { exportBackup, hasPendingSave, loadState, readBackupFile, scheduleSave } from './api.js';
import { getAnalyticsChartState, renderAnalyticsView } from './analytics.js';
import { createDisciplinesController } from './disciplines.js';
import { renderWeeklyGrid } from './grid.js';
import { createBlockModalController } from './modal.js';
import { initMacosPopups } from './macos-popup.js';
import { createQuestionsController } from './questions.js';
import { createReviewsController } from './reviews.js';
import { exportReportPdf, exportReportPng } from './report-export.js';
import {
  ANPEC_DISCIPLINES,
  MONTH_SHORT,
  REVIEW_STAGE_LIST,
  REVIEW_STAGE_META,
  REVIEW_STAGES,
  addDays,
  applyQuestionContentProgress,
  cleanupOrphanAutoFsrsOnProgressDrop,
  computeAnpecMetrics,
  computeEvolutionSeries,
  computeFsrsQueue,
  computeQuestionDifficultyMetrics,
  computeStudyTimeSlices,
  computeWeekSummary,
  createId,
  ensureModuleStageFsrsOnProgress,
  escapeHtml,
  formatMinutes,
  formatWeekRange,
  getBlockPlannedMinutes,
  getItemProgress,
  getItemRef,
  getItemReviewStage,
  getModuleReviewCard,
  getReviewScheduleSettings,
  getSwatch,
  getWeekDays,
  getWeekStart,
  inferQuestionStage,
  makeModuleReviewKey,
  normalizeReviewStage,
  parseLocalDate,
  recordProgressDelta,
  removeModuleFromFsrs,
  reviewModuleWithFsrs,
  setItemProgressField,
  syncWeeklyReviewBlock,
  toISODate,
} from './state.js';
import { formatIntervalLabel, parseIsoDateLocal } from './fsrs.js';
import { createTimerController } from './timer.js';

let appState = null;
let currentWeekStart = getWeekStart(new Date());
let activeView = 'grid';
let filterDisciplineId = null;
let lastConflictToastKey = '';

// DOM refs
const sidebarEl = document.getElementById('sidebar');
const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
const viewTabs = Array.from(document.querySelectorAll('.view-tab'));
const viewPanes = {
  grid: document.getElementById('view-grid'),
  disciplines: document.getElementById('view-disciplines'),
  questions: document.getElementById('view-questions'),
  reviews: document.getElementById('view-reviews'),
  analytics: document.getElementById('view-analytics'),
};
const navReviewsBadge = document.getElementById('nav-reviews-badge');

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

const resetModal = document.getElementById('reset-progress-modal');
const resetForm = document.getElementById('reset-progress-form');
const closeResetModalBtn = document.getElementById('close-reset-modal-btn');
const cancelResetModalBtn = document.getElementById('cancel-reset-modal-btn');
const resetOptProgress = document.getElementById('reset-opt-progress');
const resetOptReviews = document.getElementById('reset-opt-reviews');
const resetOptQuestions = document.getElementById('reset-opt-questions');

function showToast(message, { actionLabel = null, onAction = null, durationMs = 3400 } = {}) {
  const el = document.createElement('div');
  el.className = actionLabel ? 'toast has-action' : 'toast';
  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  el.appendChild(msgSpan);

  let timerId = null;
  const dismiss = () => {
    if (timerId) clearTimeout(timerId);
    el.remove();
  };

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      dismiss();
      onAction();
    });
    el.appendChild(btn);
  }

  toastContainer.appendChild(el);
  timerId = setTimeout(dismiss, durationMs);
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
    const nextNeedsReview = !prog.needsReview;
    setItemProgressField(appState, itemId, {
      needsReview: nextNeedsReview,
    });
  }

  let autoScheduledToast = null;
  if (nextDone !== prevDone) {
    recordProgressDelta(appState, ref.item, nextDone - prevDone);
    const itemStage = getItemReviewStage(ref.item);
    if (itemStage) {
      if (nextDone >= ref.item.totalCount) {
        const modInit = ensureModuleStageFsrsOnProgress(appState, ref.mod.id, itemStage);
        if (modInit?.created && modInit.srs?.dueDate) {
          const dt = parseIsoDateLocal(modInit.srs.dueDate);
          const dateStr = dt ? `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}` : modInit.srs.dueDate;
          const stageLabel = REVIEW_STAGE_META[itemStage]?.shortLabel || itemStage;
          autoScheduledToast = `${ref.mod.name} (${stageLabel}) concluído · revisão agendada para ${dateStr}.`;
        }
      } else if (nextDone < prevDone) {
        cleanupOrphanAutoFsrsOnProgressDrop(appState, ref.mod.id, itemStage);
      }
    }
  }

  if (skipRender) {
    scheduleSave(appState, true);
  } else {
    commitChange(true);
  }
  if (autoScheduledToast) {
    showToast(autoScheduledToast);
  }
}

const disciplinesCtrl = createDisciplinesController({
  getState: () => appState,
  onItemAction: handleItemAction,
  onOpenReviews: (discId, stage) => {
    setActiveView('reviews');
    reviewsCtrl.focusDisciplineAndStage(discId, stage);
  },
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
  onLogFreeSession: (minsToAdd, targetBlockId) => {
    if (targetBlockId) {
      const block = appState.blocks.find((b) => b.id === targetBlockId);
      if (block) {
        block.actualMinutes = Number(block.actualMinutes || 0) + minsToAdd;
        commitChange(true);
        showToast(`+${minsToAdd} min da sessão livre registrados em “${block.title || 'Bloco'}”.`);
        return;
      }
    }
    const now = new Date();
    const todayIso = toISODate(now);
    const durationSlots = Math.max(1, Math.min(24, Math.ceil(minsToAdd / 15)));
    const endSlotRaw = Math.min(96, Math.max(1, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15)));
    const startSlot = Math.max(0, endSlotRaw - durationSlots);
    const endSlot = Math.min(96, Math.max(startSlot + 1, endSlotRaw));
    appState.blocks.push({
      id: createId('blk'),
      kind: 'study',
      date: todayIso,
      startSlot,
      endSlot,
      title: 'Sessão livre de estudo',
      notes: `Registrado pelo cronômetro (+${minsToAdd} min).`,
      actualMinutes: minsToAdd,
      entries: [],
    });
    commitChange(true);
    showToast(`Sessão livre (+${minsToAdd} min) salva como novo bloco na grade de hoje.`);
  },
  onNotify: showToast,
});

function isModuleInActiveFsrs(moduleId, stage) {
  const { pauseAprendendo } = getReviewScheduleSettings(appState);
  if (stage) {
    if (pauseAprendendo && stage === REVIEW_STAGES.APRENDENDO) return false;
    return Boolean(getModuleReviewCard(appState, moduleId, stage));
  }
  return REVIEW_STAGE_LIST.some((stg) => {
    if (pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO) return false;
    return Boolean(getModuleReviewCard(appState, moduleId, stg));
  });
}

const questionsCtrl = createQuestionsController({
  getState: () => appState,
  onAddQuestionLogs: (entries, opts = {}) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    if (!Array.isArray(appState.questionLogs)) appState.questionLogs = [];
    appState.questionLogs.push(...entries);

    let progressNote = '';
    if (opts.syncContentProgress) {
      const first = entries[0];
      const syncRes = applyQuestionContentProgress(appState, {
        disciplineId: first.disciplineId,
        moduleId: first.moduleId,
        stage: opts.stage || first.stage || REVIEW_STAGES.PRATICANDO_L1,
        count: entries.length,
      });
      if (syncRes.applied > 0) {
        progressNote = ` · +${syncRes.applied} em Conteúdo`;
      }
      if (syncRes.autoScheduled?.srs?.dueDate) {
        const dt = parseIsoDateLocal(syncRes.autoScheduled.srs.dueDate);
        const dateStr = dt ? `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}` : syncRes.autoScheduled.srs.dueDate;
        progressNote += ` · revisão agendada para ${dateStr}`;
      }
    }

    commitChange(true);

    const anyFlagged = entries.some((e) => e.includeInReview);
    const firstEntry = entries[0];
    const notInFsrsHint =
      anyFlagged && !isModuleInActiveFsrs(firstEntry.moduleId, inferQuestionStage(firstEntry))
        ? ' · módulo ainda fora do FSRS (veja em Revisões).'
        : '';
    const dupNote =
      Array.isArray(opts.skippedDuplicates) && opts.skippedDuplicates.length > 0
        ? ` (${opts.skippedDuplicates.length} duplicada(s) ignorada(s))`
        : '';

    showToast(
      `${entries.length === 1 ? '1 questão adicionada' : `${entries.length} questões adicionadas`}${progressNote}${dupNote}${notInFsrsHint}`,
    );
  },
  onUpdateQuestionDifficulty: (logId, nextDifficulty) => {
    if (!Array.isArray(appState.questionLogs)) return;
    const target = appState.questionLogs.find((q) => q.id === logId);
    if (!target) return;
    target.difficulty = nextDifficulty;
    commitChange(true);
  },
  onUpdateQuestionLog: (logId, patch) => {
    if (!Array.isArray(appState.questionLogs)) return;
    const target = appState.questionLogs.find((q) => q.id === logId);
    if (!target) return;
    if (patch.note !== undefined) {
      if (patch.note) target.note = patch.note;
      else delete target.note;
    }
    if (patch.stage) target.stage = patch.stage;
    if (patch.phase) target.phase = patch.phase;
    if (patch.date) target.date = patch.date;
    if (patch.elapsedSeconds !== undefined) target.elapsedSeconds = patch.elapsedSeconds;
    commitChange(true);
    showToast('Registro atualizado.');
  },
  onToggleQuestionReview: (logId) => {
    if (!Array.isArray(appState.questionLogs)) return;
    const target = appState.questionLogs.find((q) => q.id === logId);
    if (!target) return;
    target.includeInReview = !target.includeInReview;
    commitChange(true);
    if (target.includeInReview) {
      const inFsrs = isModuleInActiveFsrs(target.moduleId, inferQuestionStage(target));
      showToast(
        inFsrs
          ? `${target.questionRef} incluída nas observações da revisão do módulo.`
          : `${target.questionRef} marcada ★ · módulo ainda fora do FSRS (aparece em Revisões → Questões aguardando ciclo).`,
        {
          actionLabel: inFsrs ? null : 'Abrir Revisões',
          onAction: inFsrs
            ? null
            : () => {
                setActiveView('reviews');
                reviewsCtrl.focusDisciplineAndStage(target.disciplineId, 'all');
              },
          durationMs: inFsrs ? 3400 : 6000,
        },
      );
    } else {
      showToast(`${target.questionRef} removida das observações de revisão.`);
    }
  },
  onDeleteQuestionLog: (logId) => {
    if (!Array.isArray(appState.questionLogs)) return;
    appState.questionLogs = appState.questionLogs.filter((q) => q.id !== logId);
    commitChange(true);
    showToast('Registro removido.');
  },
  onNotify: showToast,
});

function notifyReviewSyncOutcome(syncRes) {
  if (!syncRes) return;
  if (Array.isArray(syncRes.shifted) && syncRes.shifted.length > 0) {
    for (const item of syncRes.shifted) {
      showToast(`Revisão ocupou o horário · “${item.blockTitle}” movido para ${item.toRange}.`);
    }
  }
  if (Array.isArray(syncRes.conflicts) && syncRes.conflicts.length > 0) {
    const sig = syncRes.conflicts.map((c) => `${c.blockId}@${c.date}:${c.blockRange}`).sort().join('|');
    if (sig !== lastConflictToastKey) {
      lastConflictToastKey = sig;
      showToast('Conflito na revisão FSRS: a próxima faixa já está ocupada. Ajuste manualmente na grade.');
    }
  } else {
    lastConflictToastKey = '';
  }
}

const reviewsCtrl = createReviewsController({
  getState: () => appState,
  getWeekStart: () => currentWeekStart,
  onRateModuleReview: (moduleId, rating, stage) => {
    const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
    const cardKey = makeModuleReviewKey(moduleId, normStage);
    const hadKeyed = Boolean(appState.moduleReviews && Object.prototype.hasOwnProperty.call(appState.moduleReviews, cardKey));
    const prevKeyed = hadKeyed ? structuredClone(appState.moduleReviews[cardKey]) : null;
    const hadLegacy = Boolean(
      normStage === REVIEW_STAGES.APRENDENDO &&
        appState.moduleReviews &&
        Object.prototype.hasOwnProperty.call(appState.moduleReviews, moduleId),
    );
    const prevLegacy = hadLegacy ? structuredClone(appState.moduleReviews[moduleId]) : null;

    const updated = reviewModuleWithFsrs(appState, moduleId, rating, { stage: normStage });
    if (!updated) return;
    const syncRes = syncWeeklyReviewBlock(appState, currentWeekStart);
    commitChange(true);
    notifyReviewSyncOutcome(syncRes);
    const dt = parseIsoDateLocal(updated.dueDate);
    const dateStr = dt ? `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}` : updated.dueDate;
    const stageLabel = REVIEW_STAGE_META[updated.stage]?.shortLabel || updated.stage;
    showToast(
      `${updated.mod.name} (${stageLabel}) · próxima revisão em ${formatIntervalLabel(updated.intervalDays)} (${dateStr}).`,
      {
        actionLabel: 'Desfazer',
        durationMs: 7500,
        onAction: () => {
          if (!appState.moduleReviews) appState.moduleReviews = {};
          if (hadKeyed) appState.moduleReviews[cardKey] = prevKeyed;
          else delete appState.moduleReviews[cardKey];
          if (hadLegacy) appState.moduleReviews[moduleId] = prevLegacy;
          syncWeeklyReviewBlock(appState, currentWeekStart);
          commitChange(true);
          showToast(`Avaliação de ${updated.mod.name} (${stageLabel}) desfeita.`);
        },
      },
    );
  },
  onRemoveModuleReview: (moduleId, stage) => {
    const removed = removeModuleFromFsrs(appState, moduleId, stage);
    if (!removed) return;
    const syncRes = syncWeeklyReviewBlock(appState, currentWeekStart);
    commitChange(true);
    notifyReviewSyncOutcome(syncRes);
    showToast('Etapa removida do ciclo de revisões.');
  },
  onUpdateReviewSchedule: (patch) => {
    const current = getReviewScheduleSettings(appState);
    if (!appState.settings) appState.settings = {};
    appState.settings.reviewSchedule = { ...current, ...patch };
    let syncRes = null;
    if (patch.enabled === false) {
      // Keep user-edited blocks; remove untouched auto review blocks if disabled
      appState.blocks = appState.blocks.filter((b) => !(b.isReviewBlock && !b.userAdjusted));
    } else {
      syncRes = syncWeeklyReviewBlock(appState, currentWeekStart, { forceRecreate: Boolean(patch.enabled) });
    }
    commitChange(true);
    notifyReviewSyncOutcome(syncRes);
    if (patch.pauseAprendendo === true) {
      showToast('Revisões do Aprendendo pausadas — apenas Praticando (Lista 1 e Lista 2) ativo.');
    } else if (patch.pauseAprendendo === false) {
      showToast('Revisões do Aprendendo retomadas.');
    } else {
      showToast('Configuração de revisões FSRS atualizada.');
    }
  },
  onForceSyncReviewBlock: () => {
    if (!appState.settings) appState.settings = {};
    const sched = getReviewScheduleSettings(appState);
    if (!sched.enabled) {
      appState.settings.reviewSchedule = { ...sched, enabled: true };
    }
    const syncRes = syncWeeklyReviewBlock(appState, currentWeekStart, { forceRecreate: true });
    commitChange(true);
    notifyReviewSyncOutcome(syncRes);
    const weekSet = new Set(getWeekDays(currentWeekStart).map((d) => d.iso));
    const hasBlockThisWeek = appState.blocks.some((b) => b.isReviewBlock && weekSet.has(b.date));
    showToast(
      hasBlockThisWeek
        ? 'Bloco semanal de revisão atualizado na grade.'
        : 'Nenhuma revisão vencendo nesta semana — o bloco será criado automaticamente nas semanas com revisões.',
    );
  },
  onOpenGrid: () => {
    setActiveView('grid');
  },
  onGoToContent: (discId, modId) => {
    setActiveView('disciplines');
    disciplinesCtrl.setDisciplineAndModule(discId, modId);
  },
  onUnflagReviewQuestion: (logId) => {
    if (!Array.isArray(appState.questionLogs)) return;
    const target = appState.questionLogs.find((q) => q.id === logId);
    if (!target) return;
    target.includeInReview = false;
    commitChange(true);
    showToast(`${target.questionRef} marcada como revisitada.`);
  },
});

const blockModalCtrl = createBlockModalController({
  getState: () => appState,
  getWeekStart: () => currentWeekStart,
  onItemAction: handleItemAction,
  onSaveBlock: (payload, isEdit) => {
    if (isEdit) {
      const idx = appState.blocks.findIndex((b) => b.id === payload.id);
      if (idx !== -1) {
        const prev = appState.blocks[idx];
        appState.blocks[idx] = {
          ...payload,
          ...(prev.isReviewBlock ? { isReviewBlock: true, userAdjusted: true } : {}),
        };
      }
    } else {
      appState.blocks.push(payload);
    }
    commitChange(true);
    showToast(isEdit ? 'Bloco atualizado.' : 'Bloco adicionado à grade.');
  },
  onDeleteBlock: (blockId) => {
    const target = appState.blocks.find((b) => b.id === blockId);
    if (target?.isReviewBlock) {
      const weekIso = toISODate(getWeekStart(parseLocalDate(target.date)));
      if (!appState.settings) appState.settings = {};
      if (!Array.isArray(appState.settings.dismissedReviewWeeks)) {
        appState.settings.dismissedReviewWeeks = [];
      }
      if (!appState.settings.dismissedReviewWeeks.includes(weekIso)) {
        appState.settings.dismissedReviewWeeks.push(weekIso);
      }
    }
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
    const goalHrs = Number(appState.settings?.disciplineGoals?.[disc.id] ?? disc.defaultWeeklyGoalHours ?? 6);
    const goalPct = goalHrs > 0 ? Math.min(100, Math.round((mins / (goalHrs * 60)) * 100)) : 0;
    const isSelected = filterDisciplineId === disc.id;
    return `
      <li>
        <button
          type="button"
          class="disc-filter-btn ${isSelected ? 'is-selected' : ''}"
          data-disc-id="${escapeHtml(disc.id)}"
          title="Semana: ${formatMinutes(mins)} de ${goalHrs}h meta (${goalPct}%)"
        >
          <div class="disc-filter-row-top">
            <span class="disc-filter-left">
              <span class="disc-swatch" style="background:${sw.color}"></span>
              <span class="disc-filter-name">${escapeHtml(disc.name)}</span>
            </span>
            <span class="disc-filter-hours tabular">${formatMinutes(mins)}<span class="disc-filter-goal">/${goalHrs}h</span></span>
          </div>
          <div class="disc-filter-goal-track">
            <div class="disc-filter-goal-fill" style="width:${goalPct}%;background:${sw.color}"></div>
          </div>
        </button>
      </li>
    `;
  }).join('');

  clearFilterBtn.hidden = !filterDisciplineId;
  const rangeVal = `${appState.settings.startHour ?? 6}-${appState.settings.endHour ?? 23}`;
  hourRangeSelect.value = rangeVal === '0-24' ? '0-24' : '6-23';
}

function renderAll() {
  if (appState) {
    const syncRes = syncWeeklyReviewBlock(appState, currentWeekStart);
    if (syncRes.changed) {
      scheduleSave(appState, false);
    }
    notifyReviewSyncOutcome(syncRes);
  }
  weekRangeLabel.textContent = formatWeekRange(currentWeekStart);
  renderSidebar();

  if (navReviewsBadge && appState) {
    const dueCount = computeFsrsQueue(appState, { stage: 'all', disciplineId: 'all' }).dueCount;
    navReviewsBadge.textContent = String(dueCount);
    navReviewsBadge.hidden = dueCount <= 0;
  }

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
        if (block.isReviewBlock) {
          block.userAdjusted = true;
        }
        commitChange(true);
      },
      onStartTimerForBlock: (blockId) => {
        timerCtrl.openForBlock(blockId);
      },
      onItemAction: (itemId, action) => {
        handleItemAction(itemId, action, { skipRender: true });
      },
      onOpenReviews: (dateIso) => {
        setActiveView('reviews');
        if (dateIso) reviewsCtrl.focusDate(dateIso);
      },
    });
  } else if (activeView === 'disciplines') {
    disciplinesCtrl.render();
  } else if (activeView === 'questions') {
    questionsCtrl.render();
  } else if (activeView === 'reviews') {
    reviewsCtrl.render();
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
      onOpenReviews: (dateIso) => {
        setActiveView('reviews');
        if (dateIso) reviewsCtrl.focusDate(dateIso);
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
  const prevBlocks = appState.blocks.filter((b) => prevSet.has(b.date) && !b.isReviewBlock);

  if (prevBlocks.length === 0) {
    showToast('Não há blocos de estudo/agenda pessoal na semana anterior para copiar.');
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
  showToast(`${prevBlocks.length} ${prevBlocks.length === 1 ? 'bloco copiado' : 'blocos copiados'} da semana anterior (revisão FSRS gerenciada automaticamente).`);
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

function openResetModal() {
  if (!resetModal) return;
  if (resetOptProgress) resetOptProgress.checked = true;
  if (resetOptReviews) resetOptReviews.checked = true;
  if (resetOptQuestions) resetOptQuestions.checked = false;
  resetModal.hidden = false;
}

function closeResetModal() {
  if (resetModal) resetModal.hidden = true;
}

resetProgressBtn.addEventListener('click', () => {
  backupDropdown.hidden = true;
  openResetModal();
});

closeResetModalBtn?.addEventListener('click', closeResetModal);
cancelResetModalBtn?.addEventListener('click', closeResetModal);
resetModal?.addEventListener('click', (e) => {
  if (e.target === resetModal) closeResetModal();
});

resetForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const clearProgress = Boolean(resetOptProgress?.checked);
  const clearReviews = Boolean(resetOptReviews?.checked);
  const clearQuestions = Boolean(resetOptQuestions?.checked);
  if (!clearProgress && !clearReviews && !clearQuestions) {
    showToast('Selecione pelo menos uma opção para zerar.');
    return;
  }
  const clearedLabels = [];
  if (clearProgress) {
    appState.progress = {};
    appState.history = {};
    clearedLabels.push('progresso');
  }
  if (clearReviews) {
    appState.moduleReviews = {};
    appState.blocks = (appState.blocks || []).filter((b) => !(b.isReviewBlock && !b.userAdjusted));
    if (appState.settings) appState.settings.dismissedReviewWeeks = [];
    clearedLabels.push('revisões FSRS');
  }
  if (clearQuestions) {
    appState.questionLogs = [];
    clearedLabels.push('questões');
  }
  closeResetModal();
  commitChange(true);
  showToast(`Dados zerados: ${clearedLabels.join(', ')}.`);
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
    fsrsReviews: false,
    questionDifficulty: false,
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
  const fsrsQueue = computeFsrsQueue(appState, { stage: 'all', disciplineId: 'all' });
  const questionDifficulty = computeQuestionDifficultyMetrics(appState, { phase: chartState.panelPhase || 'all' });
  const flaggedQuestionsCount = (Array.isArray(appState.questionLogs) ? appState.questionLogs : []).filter(
    (q) => q && q.includeInReview,
  ).length;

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
    fsrsQueue,
    questionDifficulty,
    flaggedQuestionsCount,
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
    if (resetModal && !resetModal.hidden) closeResetModal();
    backupDropdown.hidden = true;
    return;
  }

  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (blockModalCtrl.isOpen() || (exportModal && !exportModal.hidden)) return;

  if ((e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    newBlockBtn.click();
  }
});

let stateEventSource = null;
let stateReloadInFlight = false;
let stateReloadQueued = false;

async function reloadStateFromDisk() {
  if (hasPendingSave()) {
    setTimeout(() => {
      reloadStateFromDisk();
    }, 150);
    return;
  }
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
  const isElectron = /Electron/i.test(navigator.userAgent || '');
  const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || '');
  if (isElectron && isMac) {
    document.body.classList.add('is-macos-electron');
  }
  initMacosPopups();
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
