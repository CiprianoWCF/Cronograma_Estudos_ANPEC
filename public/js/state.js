import {
  ANPEC_DISCIPLINES,
  getAllModuleItems,
  getDisciplineById,
  getItemPriority,
  getItemProgress,
  getItemRef,
  getModuleById,
  getModuleRefById,
} from './anpec-catalog.js';
import {
  FSRS_RATINGS,
  applyFsrsReview,
  computeRetrievability,
  createInitialFsrsCard,
  diffDaysIso,
  getLocalTodayIso,
  previewFsrsRatings,
} from './fsrs.js';

export const DEFAULT_REVIEW_SCHEDULE = Object.freeze({
  enabled: true,
  weekdayIndex: 4, // 0=Seg .. 4=Sex, or 'auto' (dia útil com mais revisões)
  shift: 'afternoon', // 'morning' (08:00–12:00) | 'afternoon' (14:00–18:00)
  retention: 0.9,
  pauseAprendendo: false,
});

export const COLOR_PALETTE = {
  cobalt: { label: 'Azul', color: '#0088FF', tint: 'rgba(0, 136, 255, 0.10)', border: 'rgba(0, 136, 255, 0.28)' },
  emerald: { label: 'Verde', color: '#26BF4D', tint: 'rgba(52, 199, 89, 0.11)', border: 'rgba(38, 191, 77, 0.30)' },
  plum: { label: 'Índigo', color: '#6155F5', tint: 'rgba(97, 85, 245, 0.10)', border: 'rgba(97, 85, 245, 0.28)' },
  amber: { label: 'Laranja', color: '#FF8D28', tint: 'rgba(255, 141, 40, 0.12)', border: 'rgba(255, 141, 40, 0.32)' },
  crimson: { label: 'Vermelho', color: '#FF383C', tint: 'rgba(255, 56, 60, 0.10)', border: 'rgba(255, 56, 60, 0.28)' },
  petrol: { label: 'Turquesa', color: '#00B3BF', tint: 'rgba(0, 195, 208, 0.11)', border: 'rgba(0, 179, 191, 0.30)' },
};

export const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export {
  ANPEC_DISCIPLINES,
  getAllModuleItems,
  getDisciplineById,
  getItemPriority,
  getItemProgress,
  getItemRef,
  getModuleById,
  getModuleRefById,
};

let fallbackSeq = 0;

export function createId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${prefix}-${hex}`;
  }
  fallbackSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackSeq.toString(36)}`;
}

export function parseLocalDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function getWeekStart(date = new Date()) {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = local.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(local, diff);
}

export function getWeekDays(weekStartDate) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStartDate, i);
    return {
      index: i,
      date,
      iso: toISODate(date),
      weekday: WEEKDAY_SHORT[i],
      dayNum: date.getDate(),
      monthShort: MONTH_SHORT[date.getMonth()],
    };
  });
}

export function formatWeekRange(weekStartDate) {
  const end = addDays(weekStartDate, 6);
  const startDay = weekStartDate.getDate();
  const endDay = end.getDate();
  const startMonth = MONTH_SHORT[weekStartDate.getMonth()];
  const endMonth = MONTH_SHORT[end.getMonth()];
  const year = end.getFullYear();
  if (startMonth === endMonth) {
    return `${startDay}–${endDay} ${endMonth} ${year}`;
  }
  return `${startDay} ${startMonth} – ${endDay} ${endMonth} ${year}`;
}

export function slotToTime(slot) {
  const totalMinutes = slot * 15;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatMinutes(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function getSwatch(colorKey) {
  return COLOR_PALETTE[colorKey] || COLOR_PALETTE.cobalt;
}

export function getBlockPlannedMinutes(block) {
  const startSlot = Math.min(96, Math.max(0, Number(block?.startSlot ?? 0)));
  const endSlot = Math.min(96, Math.max(0, Number(block?.endSlot ?? 0)));
  if (!Number.isFinite(startSlot) || !Number.isFinite(endSlot)) return 15;
  return Math.max(15, (endSlot - startSlot) * 15);
}

export function setItemProgressField(state, itemId, patch) {
  if (!state.progress) state.progress = {};
  const existing = state.progress[itemId] || {};
  const next = { ...existing, ...patch };
  state.progress[itemId] = next;
}

export function computeForecastDate(pendingCount, weeklyRate) {
  if (pendingCount <= 0) return 'Concluído';
  const rate = Number(weeklyRate || 0);
  if (rate <= 0) return '—';
  const daysNeeded = Math.ceil((pendingCount / rate) * 7);
  const target = addDays(new Date(), daysNeeded);
  const dd = String(target.getDate()).padStart(2, '0');
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const yyyy = target.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function computeRecentWeeklyPace(state, weeks = 4) {
  const currentMonday = getWeekStart(new Date());
  const history = state?.history && typeof state.history === 'object' ? state.history : {};
  const validWeekDates = Object.keys(history)
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .map((k) => parseLocalDate(k))
    .filter((d) => !Number.isNaN(d.getTime()) && d <= currentMonday)
    .sort((a, b) => a - b);

  const windowIsos = [];
  for (let i = 0; i < weeks; i += 1) {
    windowIsos.push(toISODate(addDays(currentMonday, -7 * i)));
  }

  let apSum = 0;
  let prSum = 0;
  let activeApWeeks = 0;
  let activePrWeeks = 0;

  for (const iso of windowIsos) {
    const wk = history[iso];
    if (!wk || typeof wk !== 'object') continue;
    const apTotal = Object.values(wk.aprendendo || {}).reduce((acc, v) => acc + Math.max(0, Number(v || 0)), 0);
    const prTotal = Object.values(wk.praticando || {}).reduce((acc, v) => acc + Math.max(0, Number(v || 0)), 0);
    apSum += apTotal;
    prSum += prTotal;
    if (apTotal > 0) activeApWeeks += 1;
    if (prTotal > 0) activePrWeeks += 1;
  }

  let elapsedSpanWeeks = 1;
  if (validWeekDates.length > 0) {
    const earliest = validWeekDates[0];
    const diffWeeks = Math.floor((currentMonday.getTime() - earliest.getTime()) / (7 * 86400000)) + 1;
    elapsedSpanWeeks = Math.max(1, Math.min(weeks, diffWeeks));
  }

  return {
    windowWeeks: elapsedSpanWeeks,
    aprendendoTotal: apSum,
    praticandoTotal: prSum,
    aprendendoWeeklyRate: apSum > 0 ? Number((apSum / elapsedSpanWeeks).toFixed(1)) : 0,
    praticandoWeeklyRate: prSum > 0 ? Number((prSum / elapsedSpanWeeks).toFixed(1)) : 0,
    activeApWeeks,
    activePrWeeks,
  };
}

export function computeAnpecMetrics(state) {
  const strategy = state.settings?.strategy || 'extensivo';
  const weeklyActivitiesGoal = Number(state.settings?.weeklyActivitiesGoal ?? 100);
  const weeklyQuestionsGoal = Number(state.settings?.weeklyQuestionsGoal ?? 100);
  const recentPace = computeRecentWeeklyPace(state, 4);

  const emptyPhase = () => ({
    totalItems: 0,
    includedItems: 0,
    doneItems: 0,
    totalCount: 0,
    includedCount: 0,
    doneCount: 0,
    pendingCount: 0,
    byPriority: {
      3: { included: 0, done: 0 },
      2: { included: 0, done: 0 },
      1: { included: 0, done: 0 },
    },
  });

  const aprendendo = emptyPhase();
  const praticando = emptyPhase();
  const byDiscipline = new Map();
  const reviewItems = [];

  for (const disc of ANPEC_DISCIPLINES) {
    const dAprendendo = emptyPhase();
    const dPraticando = emptyPhase();

    for (const mod of disc.modules) {
      for (const item of getAllModuleItems(mod)) {
        const prog = getItemProgress(state, item);
        const prio = getItemPriority(item, strategy);
        const target = item.phase === 'aprendendo' ? aprendendo : praticando;
        const dTarget = item.phase === 'aprendendo' ? dAprendendo : dPraticando;

        target.totalItems += 1;
        target.totalCount += item.totalCount;
        dTarget.totalItems += 1;
        dTarget.totalCount += item.totalCount;

        if (prog.included) {
          target.includedItems += 1;
          target.includedCount += item.totalCount;
          target.doneCount += prog.doneCount;
          if (prog.isDone) target.doneItems += 1;
          target.byPriority[prio].included += item.totalCount;
          target.byPriority[prio].done += prog.doneCount;

          dTarget.includedItems += 1;
          dTarget.includedCount += item.totalCount;
          dTarget.doneCount += prog.doneCount;
          if (prog.isDone) dTarget.doneItems += 1;
          dTarget.byPriority[prio].included += item.totalCount;
          dTarget.byPriority[prio].done += prog.doneCount;
        }

        if (prog.needsReview) {
          reviewItems.push({ disc, mod, item, progress: prog, priority: prio });
        }
      }
    }

    dAprendendo.pendingCount = Math.max(0, dAprendendo.includedCount - dAprendendo.doneCount);
    dPraticando.pendingCount = Math.max(0, dPraticando.includedCount - dPraticando.doneCount);
    byDiscipline.set(disc.id, { disc, aprendendo: dAprendendo, praticando: dPraticando });
  }

  aprendendo.pendingCount = Math.max(0, aprendendo.includedCount - aprendendo.doneCount);
  praticando.pendingCount = Math.max(0, praticando.includedCount - praticando.doneCount);
  aprendendo.forecastDate = computeForecastDate(aprendendo.pendingCount, weeklyActivitiesGoal);
  praticando.forecastDate = computeForecastDate(praticando.pendingCount, weeklyQuestionsGoal);
  aprendendo.actualWeeklyRate = recentPace.aprendendoWeeklyRate;
  praticando.actualWeeklyRate = recentPace.praticandoWeeklyRate;
  aprendendo.actualForecastDate =
    aprendendo.pendingCount <= 0
      ? 'Concluído'
      : recentPace.aprendendoWeeklyRate > 0
        ? computeForecastDate(aprendendo.pendingCount, recentPace.aprendendoWeeklyRate)
        : 'Sem ritmo recente';
  praticando.actualForecastDate =
    praticando.pendingCount <= 0
      ? 'Concluído'
      : recentPace.praticandoWeeklyRate > 0
        ? computeForecastDate(praticando.pendingCount, recentPace.praticandoWeeklyRate)
        : 'Sem ritmo recente';

  return {
    strategy,
    recentPace,
    aprendendo,
    praticando,
    byDiscipline,
    reviewItems,
  };
}

export function recordProgressDelta(state, item, delta) {
  if (!delta) return;
  const ref = getItemRef(item.id);
  if (!ref) return;
  const weekIso = toISODate(getWeekStart(new Date()));
  if (!state.history || typeof state.history !== 'object') {
    state.history = {};
  }
  const phase = item.phase;
  const discId = ref.disc.id;

  if (delta > 0) {
    if (!state.history[weekIso]) {
      state.history[weekIso] = { aprendendo: {}, praticando: {} };
    }
    const phaseBucket = state.history[weekIso][phase] || (state.history[weekIso][phase] = {});
    phaseBucket[discId] = Math.max(0, Number(phaseBucket[discId] || 0) + delta);
    return;
  }

  let remainingToDeduct = Math.abs(delta);
  const weekKeys = Array.from(new Set([weekIso, ...Object.keys(state.history)]))
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
    .sort()
    .reverse();

  for (const key of weekKeys) {
    if (remainingToDeduct <= 0) break;
    const bucket = state.history[key]?.[phase];
    if (!bucket) continue;
    const current = Math.max(0, Number(bucket[discId] || 0));
    if (current <= 0) continue;
    const take = Math.min(current, remainingToDeduct);
    bucket[discId] = Math.max(0, current - take);
    remainingToDeduct -= take;
  }
}

export function computeEvolutionSeries(state) {
  const currentMonday = getWeekStart(new Date());
  const currentWeekIso = toISODate(currentMonday);
  const history = state.history && typeof state.history === 'object' ? state.history : {};

  const minFloorMonday = addDays(currentMonday, -7 * 260); // 5-year lower bound
  let earliestMonday = addDays(currentMonday, -35); // 6 weeks window by default
  for (const key of Object.keys(history)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      const parsed = parseLocalDate(key);
      if (!Number.isNaN(parsed.getTime()) && parsed >= minFloorMonday && parsed < earliestMonday) {
        earliestMonday = parsed;
      }
    }
  }

  const weekIsos = [];
  let cursor = earliestMonday;
  while (cursor <= currentMonday) {
    weekIsos.push(toISODate(cursor));
    cursor = addDays(cursor, 7);
  }
  if (!weekIsos.includes(currentWeekIso)) {
    weekIsos.push(currentWeekIso);
  }

  const labels = weekIsos.map((iso) => {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
  });

  // Compute current total done per discipline & phase (included items only, matching computeAnpecMetrics)
  const actualTotals = { aprendendo: {}, praticando: {} };
  for (const disc of ANPEC_DISCIPLINES) {
    let apDone = 0;
    let prDone = 0;
    for (const mod of disc.modules) {
      for (const item of getAllModuleItems(mod)) {
        const prog = getItemProgress(state, item);
        if (!prog.included) continue;
        if (item.phase === 'aprendendo') apDone += prog.doneCount;
        else prDone += prog.doneCount;
      }
    }
    actualTotals.aprendendo[disc.id] = apDone;
    actualTotals.praticando[disc.id] = prDone;
  }

  const buildPhase = (phase) => {
    const weeklyByDisc = {};
    const cumulativeByDisc = {};

    for (const disc of ANPEC_DISCIPLINES) {
      let histSum = 0;
      const arr = weekIsos.map((iso) => {
        const val = Math.max(0, Number(history[iso]?.[phase]?.[disc.id] || 0));
        histSum += val;
        return val;
      });
      const currentActual = actualTotals[phase][disc.id] || 0;
      if (currentActual > histSum && arr.length > 0) {
        arr[arr.length - 1] += currentActual - histSum;
      } else if (histSum > currentActual && arr.length > 0) {
        let excess = histSum - currentActual;
        for (let i = arr.length - 1; i >= 0 && excess > 0; i -= 1) {
          const cut = Math.min(arr[i], excess);
          arr[i] -= cut;
          excess -= cut;
        }
      }
      weeklyByDisc[disc.id] = arr;

      let running = 0;
      cumulativeByDisc[disc.id] = arr.map((v) => {
        running += v;
        return running;
      });
    }

    const weeklyTotal = weekIsos.map((_, i) =>
      ANPEC_DISCIPLINES.reduce((sum, d) => sum + weeklyByDisc[d.id][i], 0)
    );
    let runningTotal = 0;
    const cumulativeTotal = weeklyTotal.map((v) => {
      runningTotal += v;
      return runningTotal;
    });

    return {
      weekly: { byDisc: weeklyByDisc, total: weeklyTotal },
      cumulative: { byDisc: cumulativeByDisc, total: cumulativeTotal },
    };
  };

  return {
    weekIsos,
    labels,
    aprendendo: buildPhase('aprendendo'),
    praticando: buildPhase('praticando'),
  };
}

export function computeStudyTimeSlices(state, weekStart, { scope = 'week', source = 'planned' } = {}) {
  const weekDateSet = scope === 'week' ? new Set(getWeekDays(weekStart).map((d) => d.iso)) : null;
  const minsMap = new Map(ANPEC_DISCIPLINES.map((d) => [d.id, 0]));
  let reviewMinutes = 0;
  let unassignedMinutes = 0;
  let totalMinutes = 0;

  for (const block of state.blocks || []) {
    if (block.kind === 'personal') continue;
    if (weekDateSet && !weekDateSet.has(block.date)) continue;

    const mins = source === 'actual' ? Math.max(0, Number(block.actualMinutes || 0)) : getBlockPlannedMinutes(block);
    if (mins <= 0) continue;

    if (block.isReviewBlock) {
      reviewMinutes += mins;
      totalMinutes += mins;
      continue;
    }

    const entries = Array.isArray(block.entries) ? block.entries : [];
    const validEntries = entries.filter((en) => minsMap.has(en?.disciplineId));
    if (validEntries.length === 0) {
      unassignedMinutes += mins;
      totalMinutes += mins;
      continue;
    }

    const share = mins / validEntries.length;
    for (const en of validEntries) {
      minsMap.set(en.disciplineId, minsMap.get(en.disciplineId) + share);
      totalMinutes += share;
    }
  }

  const slices = ANPEC_DISCIPLINES.map((disc) => {
    const minutes = minsMap.get(disc.id) || 0;
    const sw = getSwatch(disc.colorKey);
    const pct = totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0;
    return { disc, color: sw.color, minutes, pct };
  });

  if (reviewMinutes > 0) {
    slices.push({
      disc: { id: 'review', shortName: 'Rev.', name: 'Revisão FSRS' },
      color: '#6155F5',
      minutes: reviewMinutes,
      pct: totalMinutes > 0 ? Math.round((reviewMinutes / totalMinutes) * 100) : 0,
      isMetaSlice: true,
    });
  }

  if (unassignedMinutes > 0) {
    slices.push({
      disc: { id: 'general', shortName: 'Geral', name: 'Estudo geral' },
      color: '#8E98AB',
      minutes: unassignedMinutes,
      pct: totalMinutes > 0 ? Math.round((unassignedMinutes / totalMinutes) * 100) : 0,
      isMetaSlice: true,
    });
  }

  return { totalMinutes, reviewMinutes, unassignedMinutes, slices };
}

export function computeWeekSummary(state, weekStart) {
  const weekDateSet = new Set(getWeekDays(weekStart).map((d) => d.iso));
  const weekBlocks = (state.blocks || []).filter((b) => weekDateSet.has(b.date));

  let plannedStudyMins = 0;
  let actualStudyMins = 0;
  let plannedPersonalMins = 0;
  let reviewPlannedMins = 0;
  let reviewActualMins = 0;
  let unassignedPlannedMins = 0;
  let unassignedActualMins = 0;
  const weekDiscMins = new Map(ANPEC_DISCIPLINES.map((d) => [d.id, { planned: 0, actual: 0 }]));

  for (const block of weekBlocks) {
    const planned = getBlockPlannedMinutes(block);
    const actual = Number(block.actualMinutes || 0);
    if (block.kind === 'personal') {
      plannedPersonalMins += planned;
    } else {
      plannedStudyMins += planned;
      actualStudyMins += actual;
      if (block.isReviewBlock) {
        reviewPlannedMins += planned;
        reviewActualMins += actual;
      }
      const entries = Array.isArray(block.entries) ? block.entries : [];
      const validEntries = entries.filter((en) => weekDiscMins.has(en?.disciplineId));
      if (validEntries.length > 0) {
        const shareP = planned / validEntries.length;
        const shareA = actual / validEntries.length;
        for (const en of validEntries) {
          const row = weekDiscMins.get(en.disciplineId);
          row.planned += shareP;
          row.actual += shareA;
        }
      } else if (!block.isReviewBlock) {
        unassignedPlannedMins += planned;
        unassignedActualMins += actual;
      }
    }
  }

  return {
    plannedStudyMins,
    actualStudyMins,
    plannedPersonalMins,
    reviewPlannedMins,
    reviewActualMins,
    unassignedPlannedMins,
    unassignedActualMins,
    weekDiscMins,
  };
}

/**
 * Splits overlapping blocks within the same day into side-by-side lanes
 * so concurrent study/personal blocks never hide one another.
 */
export function layoutDayBlocks(blocks) {
  const sorted = [...blocks].sort((a, b) => a.startSlot - b.startSlot || b.endSlot - a.endSlot);
  const clusters = [];

  for (const block of sorted) {
    const lastCluster = clusters[clusters.length - 1];
    if (lastCluster && block.startSlot < lastCluster.maxEnd) {
      lastCluster.blocks.push(block);
      lastCluster.maxEnd = Math.max(lastCluster.maxEnd, block.endSlot);
    } else {
      clusters.push({ blocks: [block], maxEnd: block.endSlot });
    }
  }

  const laidOut = [];
  for (const cluster of clusters) {
    const laneEnds = [];
    const assigned = [];
    for (const block of cluster.blocks) {
      let laneIndex = laneEnds.findIndex((endSlot) => endSlot <= block.startSlot);
      if (laneIndex === -1) {
        laneIndex = laneEnds.length;
        laneEnds.push(block.endSlot);
      } else {
        laneEnds[laneIndex] = block.endSlot;
      }
      assigned.push({ block, laneIndex });
    }
    const totalLanes = Math.max(1, laneEnds.length);
    for (const item of assigned) {
      laidOut.push({
        block: item.block,
        laneIndex: item.laneIndex,
        totalLanes,
      });
    }
  }
  return laidOut;
}

function computeDifficultyPercentages(dificil, media, facil) {
  const total = dificil + media + facil;
  if (total <= 0) {
    return { dificilPct: 0, mediaPct: 0, facilPct: 0 };
  }
  const entries = [
    { key: 'dificilPct', count: dificil },
    { key: 'mediaPct', count: media },
    { key: 'facilPct', count: facil },
  ].map((e) => {
    const exact = (e.count / total) * 100;
    const base = Math.floor(exact);
    return { ...e, base, rem: exact - base };
  });

  let remainder = 100 - entries.reduce((sum, e) => sum + e.base, 0);
  const byRem = [...entries]
    .filter((e) => e.count > 0)
    .sort((a, b) => b.rem - a.rem || b.count - a.count);

  for (let i = 0; i < byRem.length && remainder > 0; i += 1) {
    byRem[i].base += 1;
    remainder -= 1;
  }

  const result = { dificilPct: 0, mediaPct: 0, facilPct: 0 };
  for (const e of entries) {
    result[e.key] = e.count > 0 ? e.base : 0;
  }
  return result;
}

export function computeQuestionDifficultyMetrics(state, { phase = 'all' } = {}) {
  const rawLogs = Array.isArray(state?.questionLogs) ? state.questionLogs : [];
  const logs =
    phase === 'aprendendo'
      ? rawLogs.filter((entry) => entry && entry.phase === 'aprendendo')
      : phase === 'praticando'
        ? rawLogs.filter((entry) => entry && entry.phase !== 'aprendendo')
        : rawLogs;
  let facil = 0;
  let media = 0;
  let dificil = 0;
  let totalSeconds = 0;

  const discMap = new Map();
  for (const disc of ANPEC_DISCIPLINES) {
    discMap.set(disc.id, {
      disc,
      color: getSwatch(disc.colorKey).color,
      total: 0,
      facil: 0,
      media: 0,
      dificil: 0,
      facilPct: 0,
      mediaPct: 0,
      dificilPct: 0,
      difficultyIndex: 0,
    });
  }

  const modMap = new Map();
  for (const entry of logs) {
    if (!entry || typeof entry !== 'object') continue;
    const disc = getDisciplineById(entry.disciplineId);
    if (!disc) continue;
    const mod = getModuleById(disc.id, entry.moduleId) || disc.modules[0];
    if (!mod) continue;

    const diff = entry.difficulty;
    if (diff !== 'facil' && diff !== 'media' && diff !== 'dificil') continue;

    if (diff === 'facil') facil += 1;
    else if (diff === 'media') media += 1;
    else dificil += 1;

    const secs = Number.isFinite(Number(entry.elapsedSeconds)) ? Math.max(0, Number(entry.elapsedSeconds)) : 0;
    totalSeconds += secs;

    const dBucket = discMap.get(disc.id);
    dBucket.total += 1;
    dBucket[diff] += 1;

    const mKey = `${disc.id}:${mod.id}`;
    let mBucket = modMap.get(mKey);
    if (!mBucket) {
      mBucket = {
        disc,
        mod,
        color: getSwatch(disc.colorKey).color,
        total: 0,
        facil: 0,
        media: 0,
        dificil: 0,
        aprendendoCount: 0,
        praticandoCount: 0,
        hardRefs: [],
      };
      modMap.set(mKey, mBucket);
    }
    mBucket.total += 1;
    mBucket[diff] += 1;
    if (entry.phase === 'aprendendo') mBucket.aprendendoCount += 1;
    else mBucket.praticandoCount += 1;
    if (diff === 'dificil' && entry.questionRef) {
      mBucket.hardRefs.push(entry.questionRef);
    }
  }

  const total = facil + media + dificil;
  const { dificilPct, mediaPct, facilPct } = computeDifficultyPercentages(dificil, media, facil);

  const byDiscipline = Array.from(discMap.values()).map((d) => {
    if (d.total > 0) {
      const pcts = computeDifficultyPercentages(d.dificil, d.media, d.facil);
      d.facilPct = pcts.facilPct;
      d.mediaPct = pcts.mediaPct;
      d.dificilPct = pcts.dificilPct;
      d.difficultyIndex = (d.dificil * 3 + d.media * 1.5) / d.total;
    }
    return d;
  });

  const hardestModules = Array.from(modMap.values())
    .map((m) => {
      const pcts = computeDifficultyPercentages(m.dificil, m.media, m.facil);
      return {
        ...m,
        facilPct: pcts.facilPct,
        mediaPct: pcts.mediaPct,
        dificilPct: pcts.dificilPct,
        difficultyScore: (m.dificil * 3 + m.media * 1.5) / m.total,
        hardRefs: m.hardRefs.slice(-6).reverse(),
      };
    })
    .sort((a, b) => b.difficultyScore - a.difficultyScore || b.dificil - a.dificil || b.total - a.total);

  return {
    total,
    facil,
    media,
    dificil,
    facilPct,
    mediaPct,
    dificilPct,
    totalSeconds,
    byDiscipline,
    hardestModules,
  };
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function getReviewScheduleSettings(state) {
  const raw = state?.settings?.reviewSchedule && typeof state.settings.reviewSchedule === 'object'
    ? state.settings.reviewSchedule
    : {};
  const enabled = raw.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_REVIEW_SCHEDULE.enabled;
  const weekdayIndex =
    raw.weekdayIndex === 'auto' ||
    (Number.isInteger(raw.weekdayIndex) && raw.weekdayIndex >= 0 && raw.weekdayIndex <= 6)
      ? raw.weekdayIndex
      : DEFAULT_REVIEW_SCHEDULE.weekdayIndex;
  const shift = raw.shift === 'morning' || raw.shift === 'afternoon' ? raw.shift : DEFAULT_REVIEW_SCHEDULE.shift;
  const retention =
    Number.isFinite(Number(raw.retention)) && Number(raw.retention) >= 0.8 && Number(raw.retention) <= 0.97
      ? Number(raw.retention)
      : DEFAULT_REVIEW_SCHEDULE.retention;
  const pauseAprendendo =
    raw.pauseAprendendo !== undefined
      ? Boolean(raw.pauseAprendendo)
      : DEFAULT_REVIEW_SCHEDULE.pauseAprendendo;
  return { enabled, weekdayIndex, shift, retention, pauseAprendendo };
}

export const REVIEW_STAGES = Object.freeze({
  APRENDENDO: 'aprendendo',
  PRATICANDO_L1: 'praticando_l1',
  PRATICANDO_L2: 'praticando_l2',
});

export const REVIEW_STAGE_LIST = Object.freeze([
  REVIEW_STAGES.APRENDENDO,
  REVIEW_STAGES.PRATICANDO_L1,
  REVIEW_STAGES.PRATICANDO_L2,
]);

export const REVIEW_STAGE_META = Object.freeze({
  aprendendo: {
    id: 'aprendendo',
    label: 'Aprendendo',
    shortLabel: 'Aprendendo',
    pillLabel: 'Aprendendo',
    description: 'Revisão do módulo sem listas do Praticando (aulas e Lista do Aprendendo).',
  },
  praticando_l1: {
    id: 'praticando_l1',
    label: 'Praticando · Lista 1',
    shortLabel: 'Lista 1',
    pillLabel: 'Lista 1',
    description: 'Revisão à parte da Lista 1 do módulo (nível intermediário/difícil).',
  },
  praticando_l2: {
    id: 'praticando_l2',
    label: 'Praticando · Lista 2',
    shortLabel: 'Lista 2',
    pillLabel: 'Lista 2',
    description: 'Revisão à parte da Lista 2 do módulo (nível mais difícil, após a Lista 1).',
  },
});

const STAGE_ALIASES = new Map([
  ['aprendendo', REVIEW_STAGES.APRENDENDO],
  ['teoria', REVIEW_STAGES.APRENDENDO],
  ['praticando_l1', REVIEW_STAGES.PRATICANDO_L1],
  ['l1', REVIEW_STAGES.PRATICANDO_L1],
  ['lista1', REVIEW_STAGES.PRATICANDO_L1],
  ['lista_1', REVIEW_STAGES.PRATICANDO_L1],
  ['praticando_l2', REVIEW_STAGES.PRATICANDO_L2],
  ['l2', REVIEW_STAGES.PRATICANDO_L2],
  ['lista2', REVIEW_STAGES.PRATICANDO_L2],
  ['lista_2', REVIEW_STAGES.PRATICANDO_L2],
]);

export function normalizeReviewStage(input) {
  const key = String(input ?? '').trim().toLowerCase();
  return STAGE_ALIASES.get(key) || null;
}

export function makeModuleReviewKey(moduleId, stage = REVIEW_STAGES.APRENDENDO) {
  const s = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  return `${moduleId}:${s}`;
}

export function moduleHasReviewStage(mod, stage) {
  if (!mod) return false;
  if (stage === REVIEW_STAGES.APRENDENDO) return Array.isArray(mod.topics) && mod.topics.length > 0;
  if (stage === REVIEW_STAGES.PRATICANDO_L1) {
    return Array.isArray(mod.lists) && mod.lists.some((l) => l.listType === 'L1');
  }
  if (stage === REVIEW_STAGES.PRATICANDO_L2) {
    return Array.isArray(mod.lists) && mod.lists.some((l) => l.listType === 'L2');
  }
  return false;
}

export function getModuleStageItems(mod, stage) {
  if (!mod) return [];
  if (stage === REVIEW_STAGES.APRENDENDO) return Array.isArray(mod.topics) ? mod.topics : [];
  if (stage === REVIEW_STAGES.PRATICANDO_L1) {
    return (Array.isArray(mod.lists) ? mod.lists : []).filter((l) => l.listType === 'L1');
  }
  if (stage === REVIEW_STAGES.PRATICANDO_L2) {
    return (Array.isArray(mod.lists) ? mod.lists : []).filter((l) => l.listType === 'L2');
  }
  return [];
}

export function getModuleStageStats(state, mod, stage = REVIEW_STAGES.APRENDENDO, strategy = 'extensivo') {
  const items = getModuleStageItems(mod, stage);
  let includedTotal = 0;
  let includedDone = 0;
  let rawTotal = 0;
  let rawDone = 0;
  let maxPriority = 1;

  for (const item of items) {
    const prog = getItemProgress(state, item);
    const prio = getItemPriority(item, strategy);
    if (prio > maxPriority) maxPriority = prio;
    rawTotal += item.totalCount;
    rawDone += prog.doneCount;
    if (prog.included) {
      includedTotal += item.totalCount;
      includedDone += prog.doneCount;
    }
  }

  const effectiveTotal = includedTotal > 0 ? includedTotal : rawTotal;
  const effectiveDone = includedTotal > 0 ? includedDone : rawDone;
  const pct = effectiveTotal > 0 ? Math.round((effectiveDone / effectiveTotal) * 100) : 0;
  const isComplete = includedTotal > 0 && includedDone >= includedTotal;

  return {
    total: effectiveTotal,
    done: effectiveDone,
    pct,
    isComplete,
    priority: maxPriority,
  };
}

export function getModuleReviewCard(state, moduleId, stage = REVIEW_STAGES.APRENDENDO) {
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  const keyed = state?.moduleReviews?.[makeModuleReviewKey(moduleId, normStage)];
  if (keyed && typeof keyed === 'object' && keyed.dueDate) return keyed;
  // Backwards compatibility: legacy moduleReviews[moduleId] maps to the 'aprendendo' stage
  if (normStage === REVIEW_STAGES.APRENDENDO) {
    const legacy = state?.moduleReviews?.[moduleId];
    if (legacy && typeof legacy === 'object' && legacy.dueDate) return legacy;
  }
  return null;
}

export function getItemReviewStage(item) {
  if (!item) return null;
  if (item.phase === 'aprendendo') return REVIEW_STAGES.APRENDENDO;
  if (item.listType === 'L1') return REVIEW_STAGES.PRATICANDO_L1;
  if (item.listType === 'L2') return REVIEW_STAGES.PRATICANDO_L2;
  return null;
}

export function ensureModuleStageFsrsOnProgress(
  state,
  moduleId,
  stage = REVIEW_STAGES.APRENDENDO,
  { todayIso = getLocalTodayIso() } = {},
) {
  const ref = getModuleRefById(moduleId);
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  if (!ref || !moduleHasReviewStage(ref.mod, normStage)) return null;
  if (!state.moduleReviews || typeof state.moduleReviews !== 'object') {
    state.moduleReviews = {};
  }
  const existing = getModuleReviewCard(state, moduleId, normStage);
  if (existing) return { created: false, stage: normStage, srs: existing };

  const strategy = state?.settings?.strategy || 'extensivo';
  const stats = getModuleStageStats(state, ref.mod, normStage, strategy);
  if (!stats.isComplete) return null;

  const { retention, pauseAprendendo } = getReviewScheduleSettings(state);
  if (normStage === REVIEW_STAGES.APRENDENDO && pauseAprendendo) {
    return null;
  }
  const initial = createInitialFsrsCard({
    todayIso,
    retention,
    initialRating: FSRS_RATINGS.GOOD,
  });
  const key = makeModuleReviewKey(moduleId, normStage);
  state.moduleReviews[key] = { ...initial, lastRating: FSRS_RATINGS.GOOD, autoCreated: true };
  return {
    created: true,
    stage: normStage,
    srs: state.moduleReviews[key],
    disc: ref.disc,
    mod: ref.mod,
  };
}

export function reviewModuleWithFsrs(
  state,
  moduleId,
  rating,
  { stage = REVIEW_STAGES.APRENDENDO, todayIso = getLocalTodayIso() } = {},
) {
  const ref = getModuleRefById(moduleId);
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  if (!ref || !moduleHasReviewStage(ref.mod, normStage)) return null;
  if (!state.moduleReviews || typeof state.moduleReviews !== 'object') {
    state.moduleReviews = {};
  }
  const { retention } = getReviewScheduleSettings(state);
  const existingSrs = getModuleReviewCard(state, moduleId, normStage);
  const updated = applyFsrsReview(existingSrs, rating, { todayIso, retention });
  const { intervalDays, ...persistedSrs } = updated;
  const key = makeModuleReviewKey(moduleId, normStage);
  state.moduleReviews[key] = {
    ...persistedSrs,
    lastRating: rating,
  };
  // Clean up legacy un-keyed entry once migrated into `${moduleId}:aprendendo`
  if (normStage === REVIEW_STAGES.APRENDENDO && Object.prototype.hasOwnProperty.call(state.moduleReviews, moduleId)) {
    delete state.moduleReviews[moduleId];
  }
  return { ...updated, intervalDays, stage: normStage, disc: ref.disc, mod: ref.mod };
}

export function removeModuleFromFsrs(state, moduleId, stage = REVIEW_STAGES.APRENDENDO) {
  if (!state?.moduleReviews || typeof state.moduleReviews !== 'object') return false;
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  const key = makeModuleReviewKey(moduleId, normStage);
  let removed = false;
  if (Object.prototype.hasOwnProperty.call(state.moduleReviews, key)) {
    delete state.moduleReviews[key];
    removed = true;
  }
  if (normStage === REVIEW_STAGES.APRENDENDO && Object.prototype.hasOwnProperty.call(state.moduleReviews, moduleId)) {
    delete state.moduleReviews[moduleId];
    removed = true;
  }
  return removed;
}

export function cleanupOrphanAutoFsrsOnProgressDrop(state, moduleId, stage = REVIEW_STAGES.APRENDENDO) {
  const ref = getModuleRefById(moduleId);
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.APRENDENDO;
  if (!ref || !moduleHasReviewStage(ref.mod, normStage)) return false;
  const existing = getModuleReviewCard(state, moduleId, normStage);
  if (!existing) return false;
  // Only auto-remove if the card was auto-created upon completion and never manually rated by the user
  if (!existing.autoCreated) return false;
  const strategy = state?.settings?.strategy || 'extensivo';
  const stats = getModuleStageStats(state, ref.mod, normStage, strategy);
  if (stats.isComplete) return false;
  return removeModuleFromFsrs(state, moduleId, normStage);
}

export function normalizeQuestionRefInput(rawRef) {
  const cleaned = String(rawRef || '')
    .trim()
    .replace(/^ANPEC\s+/i, '')
    .replace(/\s+/g, '');
  const m = /^(\d{4})\/Q0*([1-9]\d*)$/i.exec(cleaned);
  if (!m) {
    return { ok: false, error: `Código inválido "${rawRef}". Use AAAA/Q1 a AAAA/Q15 (ex.: 2024/Q5).` };
  }
  const year = Number(m[1]);
  const qNum = Number(m[2]);
  if (year < 1990 || year > 2100 || qNum < 1 || qNum > 15) {
    return {
      ok: false,
      error: `Fora dos limites da ANPEC "${rawRef}". Use ano entre 1990 e 2100 e questão entre Q1 e Q15.`,
    };
  }
  return { ok: true, normalized: `${year}/Q${qNum}` };
}

export function makeQuestionDupKey(q) {
  const normRef = String(q?.questionRef || '')
    .trim()
    .replace(/^ANPEC\s+/i, '')
    .replace(/\/Q0+(\d+)$/i, '/Q$1')
    .toUpperCase();
  const phase = q?.phase === 'aprendendo' ? 'aprendendo' : 'praticando';
  return `${q?.date || ''}|${q?.disciplineId || ''}|${q?.moduleId || ''}|${phase}|${normRef}`;
}

export function inferQuestionStage(q) {
  if (!q || typeof q !== 'object') return null;
  const explicit = normalizeReviewStage(q.stage);
  if (explicit) return explicit;
  if (q.phase === 'aprendendo') return REVIEW_STAGES.APRENDENDO;
  return null; // legacy praticando without L1/L2 distinction
}

export function questionMatchesReviewStage(q, stage, mod = null) {
  if (!stage) return true;
  const normStage = normalizeReviewStage(stage);
  if (!normStage) return true;
  const qStage = inferQuestionStage(q);
  if (qStage) return qStage === normStage;
  // Legacy praticando question (no explicit L1/L2 stage): matches L1 and L2 (or aprendendo if module has no lists)
  if (normStage === REVIEW_STAGES.PRATICANDO_L1 || normStage === REVIEW_STAGES.PRATICANDO_L2) {
    return true;
  }
  if (mod && !moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1) && !moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2)) {
    return true;
  }
  return false;
}

export function getModuleReviewQuestions(state, disciplineId, moduleId, stage = null) {
  const logs = Array.isArray(state?.questionLogs) ? state.questionLogs : [];
  const mod = stage ? getModuleById(disciplineId, moduleId) : null;
  const out = [];
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const q = logs[i];
    if (!q || !q.includeInReview) continue;
    if (q.disciplineId !== disciplineId || q.moduleId !== moduleId) continue;
    if (stage && !questionMatchesReviewStage(q, stage, mod)) continue;
    out.push(q);
  }
  return out;
}

export function getQuestionContentTargets(disciplineId, moduleId, stage) {
  const mod = getModuleById(disciplineId, moduleId);
  if (!mod) return [];
  const normStage = normalizeReviewStage(stage) || REVIEW_STAGES.PRATICANDO_L1;
  if (normStage === REVIEW_STAGES.PRATICANDO_L1) {
    return (mod.lists || []).filter((l) => l.listType === 'L1');
  }
  if (normStage === REVIEW_STAGES.PRATICANDO_L2) {
    return (mod.lists || []).filter((l) => l.listType === 'L2');
  }
  return (mod.topics || []).filter((t) => /lista/i.test(t.title || ''));
}

export function applyQuestionContentProgress(state, { disciplineId, moduleId, stage, count = 1 }) {
  const targets = getQuestionContentTargets(disciplineId, moduleId, stage);
  if (targets.length === 0 || count <= 0) {
    return { applied: 0, item: null, autoScheduled: null };
  }
  let remaining = Math.max(0, Math.floor(count));
  let totalApplied = 0;
  let lastTouched = null;
  let autoScheduled = null;

  for (const item of targets) {
    if (remaining <= 0) break;
    const prog = getItemProgress(state, item);
    const space = Math.max(0, item.totalCount - prog.doneCount);
    if (space <= 0) {
      lastTouched = item;
      continue;
    }
    const add = Math.min(space, remaining);
    const nextDone = prog.doneCount + add;
    const patch = { doneCount: nextDone };
    if (!prog.included) patch.included = true;
    setItemProgressField(state, item.id, patch);
    recordProgressDelta(state, item, add);
    totalApplied += add;
    remaining -= add;
    lastTouched = item;

    if (nextDone >= item.totalCount) {
      const itemStage = getItemReviewStage(item);
      if (itemStage) {
        const init = ensureModuleStageFsrsOnProgress(state, moduleId, itemStage);
        if (init?.created) autoScheduled = init;
      }
    }
  }

  return { applied: totalApplied, item: lastTouched || targets[0], autoScheduled };
}

export function getOrphanReviewQuestions(state, { disciplineId = 'all', stage = 'all' } = {}) {
  const logs = Array.isArray(state?.questionLogs) ? state.questionLogs : [];
  const { pauseAprendendo } = getReviewScheduleSettings(state);
  const strategy = state?.settings?.strategy || 'extensivo';
  const activeStageFilter = stage === 'all' ? 'all' : normalizeReviewStage(stage) || 'all';
  const groups = new Map();

  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const q = logs[i];
    if (!q || !q.includeInReview) continue;
    if (disciplineId !== 'all' && q.disciplineId !== disciplineId) continue;

    const disc = getDisciplineById(q.disciplineId);
    const mod = disc ? getModuleById(disc.id, q.moduleId) : null;
    if (!disc || !mod) continue;

    // Determine which active FSRS stages exist on this module
    const activeStages = [];
    for (const stg of REVIEW_STAGE_LIST) {
      if (pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO) continue;
      if (!moduleHasReviewStage(mod, stg)) continue;
      const stored = getModuleReviewCard(state, mod.id, stg);
      const stats = getModuleStageStats(state, mod, stg, strategy);
      if (stored || stats.isComplete) {
        activeStages.push(stg);
      }
    }

    const coveredByActive = activeStages.some((stg) => questionMatchesReviewStage(q, stg, mod));
    if (coveredByActive) continue;

    let targetStage = inferQuestionStage(q);
    if (!targetStage) {
      if (moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1)) {
        targetStage = REVIEW_STAGES.PRATICANDO_L1;
      } else if (moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2)) {
        targetStage = REVIEW_STAGES.PRATICANDO_L2;
      } else {
        targetStage = REVIEW_STAGES.APRENDENDO;
      }
    }
    if (pauseAprendendo && targetStage === REVIEW_STAGES.APRENDENDO) {
      if (moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1)) {
        targetStage = REVIEW_STAGES.PRATICANDO_L1;
      }
    }
    if (activeStageFilter !== 'all' && targetStage !== activeStageFilter) continue;

    const gKey = `${mod.id}:${targetStage}`;
    if (!groups.has(gKey)) {
      const sw = getSwatch(disc.colorKey);
      groups.set(gKey, {
        key: gKey,
        disc,
        mod,
        moduleId: mod.id,
        color: sw.color,
        stage: targetStage,
        stageMeta: REVIEW_STAGE_META[targetStage] || REVIEW_STAGE_META.aprendendo,
        isAprendendoPaused: pauseAprendendo && targetStage === REVIEW_STAGES.APRENDENDO,
        questions: [],
      });
    }
    groups.get(gKey).questions.push(q);
  }

  return Array.from(groups.values());
}

export function computeFsrsQueue(
  state,
  { stage = 'all', disciplineId = 'all', todayIso = getLocalTodayIso() } = {},
) {
  const strategy = state?.settings?.strategy || 'extensivo';
  const { retention, pauseAprendendo } = getReviewScheduleSettings(state);
  const questionLogs = Array.isArray(state?.questionLogs) ? state.questionLogs : [];
  const activeStageFilter = stage === 'all' ? 'all' : normalizeReviewStage(stage) || 'all';
  // On 'all': offer 'aprendendo' normally, or 'praticando_l1' automatically when Aprendendo reviews are paused
  const unscheduledTargetStage =
    activeStageFilter === 'all'
      ? pauseAprendendo
        ? REVIEW_STAGES.PRATICANDO_L1
        : REVIEW_STAGES.APRENDENDO
      : activeStageFilter;

  // Count difficult & medium questions per module and phase for lightweight context
  const moduleDiffCounts = new Map();
  for (const q of questionLogs) {
    if (!q || (q.difficulty !== 'dificil' && q.difficulty !== 'media')) continue;
    const phaseKey = q.phase === 'aprendendo' ? 'aprendendo' : 'praticando';
    const key = `${q.disciplineId}:${q.moduleId}:${phaseKey}`;
    const bucket = moduleDiffCounts.get(key) || { hard: 0, medium: 0 };
    if (q.difficulty === 'dificil') bucket.hard += 1;
    else bucket.medium += 1;
    moduleDiffCounts.set(key, bucket);
  }

  const overdue = [];
  const today = [];
  const upcoming7 = [];
  const later = [];
  const unscheduled = [];
  const byDate = new Map();
  const dueByStage = { all: 0, aprendendo: 0, praticando_l1: 0, praticando_l2: 0 };
  const scheduledByStage = { all: 0, aprendendo: 0, praticando_l1: 0, praticando_l2: 0 };
  const totalByStage = { all: 0, aprendendo: 0, praticando_l1: 0, praticando_l2: 0 };
  const dueByDiscipline = { all: 0 };
  let totalScheduled = 0;
  let retrievabilitySum = 0;
  let pausedAprendendoCount = 0;

  for (const disc of ANPEC_DISCIPLINES) {
    dueByDiscipline[disc.id] = 0;
    const sw = getSwatch(disc.colorKey);

    for (const mod of disc.modules) {
      const stageStatsMap = {};
      const stageTrackedMap = {};

      for (const stg of REVIEW_STAGE_LIST) {
        if (!moduleHasReviewStage(mod, stg)) continue;
        const stats = getModuleStageStats(state, mod, stg, strategy);
        const stored = getModuleReviewCard(state, mod.id, stg);
        stageStatsMap[stg] = stats;
        stageTrackedMap[stg] = Boolean(stored) || stats.isComplete;
      }

      for (const stg of REVIEW_STAGE_LIST) {
        if (!moduleHasReviewStage(mod, stg)) continue;
        totalByStage[stg] += 1;
        if (!(pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO)) {
          totalByStage.all += 1;
        }

        const stats = stageStatsMap[stg];
        const storedSrs = getModuleReviewCard(state, mod.id, stg);
        const hasStoredSrs = Boolean(storedSrs);
        const shouldTrack = stageTrackedMap[stg];

        // When Aprendendo reviews are paused, preserve cards silently and exclude from active queue/calendar
        if (pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO) {
          if (shouldTrack) pausedAprendendoCount += 1;
          continue;
        }
        const qPhase = stg === REVIEW_STAGES.APRENDENDO ? 'aprendendo' : 'praticando';
        const diffCounts = moduleDiffCounts.get(`${disc.id}:${mod.id}:${qPhase}`) || { hard: 0, medium: 0 };
        const previews = previewFsrsRatings(hasStoredSrs ? storedSrs : null, { todayIso, retention });

        const prereqReady =
          stg === REVIEW_STAGES.APRENDENDO
            ? true
            : stg === REVIEW_STAGES.PRATICANDO_L1
              ? Boolean(stageTrackedMap[REVIEW_STAGES.APRENDENDO])
              : Boolean(
                  moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1)
                    ? stageTrackedMap[REVIEW_STAGES.PRATICANDO_L1]
                    : stageTrackedMap[REVIEW_STAGES.APRENDENDO],
                );

        if (!shouldTrack) {
          if (stg === unscheduledTargetStage && (disciplineId === 'all' || disciplineId === disc.id)) {
            unscheduled.push({
              reviewKey: makeModuleReviewKey(mod.id, stg),
              moduleId: mod.id,
              stage: stg,
              stageMeta: REVIEW_STAGE_META[stg],
              disc,
              mod,
              color: sw.color,
              completion: stats,
              priority: stats.priority,
              previews,
              prereqReady,
              hardCount: diffCounts.hard,
              mediumCount: diffCounts.medium,
            });
          }
          continue;
        }

        const effectiveSrs = hasStoredSrs
          ? storedSrs
          : createInitialFsrsCard({
              todayIso,
              retention,
              initialRating: FSRS_RATINGS.GOOD,
            });

        const dueDate = effectiveSrs.dueDate;
        const daysUntilDue = diffDaysIso(todayIso, dueDate);
        const retrievability = computeRetrievability(effectiveSrs, todayIso);
        const retrievabilityPct = Math.round(retrievability * 100);

        let status = 'later';
        if (daysUntilDue < 0) status = 'overdue';
        else if (daysUntilDue === 0) status = 'today';
        else if (daysUntilDue <= 7) status = 'upcoming';

        scheduledByStage.all += 1;
        scheduledByStage[stg] += 1;
        if (status === 'overdue' || status === 'today') {
          dueByStage.all += 1;
          dueByStage[stg] += 1;
          if (activeStageFilter === 'all' || activeStageFilter === stg) {
            dueByDiscipline.all += 1;
            dueByDiscipline[disc.id] += 1;
          }
        }

        if (activeStageFilter !== 'all' && activeStageFilter !== stg) continue;
        if (disciplineId !== 'all' && disciplineId !== disc.id) continue;

        const entry = {
          reviewKey: makeModuleReviewKey(mod.id, stg),
          moduleId: mod.id,
          stage: stg,
          stageMeta: REVIEW_STAGE_META[stg],
          disc,
          mod,
          color: sw.color,
          completion: stats,
          priority: stats.priority,
          srs: effectiveSrs,
          hasStoredSrs,
          dueDate,
          daysUntilDue,
          retrievability,
          retrievabilityPct,
          status,
          previews,
          prereqReady,
          hardCount: diffCounts.hard,
          mediumCount: diffCounts.medium,
          reviewQuestions: getModuleReviewQuestions(state, disc.id, mod.id, stg),
        };

        totalScheduled += 1;
        retrievabilitySum += retrievability;

        if (status === 'overdue') overdue.push(entry);
        else if (status === 'today') today.push(entry);
        else if (status === 'upcoming') upcoming7.push(entry);
        else later.push(entry);

        const calendarDate = daysUntilDue < 0 ? todayIso : dueDate;
        if (!byDate.has(calendarDate)) byDate.set(calendarDate, []);
        byDate.get(calendarDate).push(entry);
      }
    }
  }

  const sortUrgency = (a, b) =>
    a.daysUntilDue - b.daysUntilDue ||
    a.retrievability - b.retrievability ||
    b.priority - a.priority;

  overdue.sort(sortUrgency);
  today.sort(sortUrgency);
  upcoming7.sort((a, b) => a.daysUntilDue - b.daysUntilDue || b.priority - a.priority);
  later.sort((a, b) => a.daysUntilDue - b.daysUntilDue || b.priority - a.priority);
  // For L1 and L2 unscheduled lists, put modules whose prerequisite stage is already active/completed first
  unscheduled.sort((a, b) => Number(b.prereqReady) - Number(a.prereqReady));

  return {
    todayIso,
    retention,
    pauseAprendendo,
    pausedAprendendoCount,
    activeStage: activeStageFilter,
    unscheduledTargetStage,
    totalInScope: activeStageFilter === 'all' ? totalByStage.all : totalByStage[activeStageFilter],
    totalScheduled,
    avgRetentionPct: totalScheduled > 0 ? Math.round((retrievabilitySum / totalScheduled) * 100) : 100,
    dueCount: overdue.length + today.length,
    overdue,
    today,
    dueNow: [...overdue, ...today],
    upcoming7,
    later,
    scheduledFuture: [...upcoming7, ...later],
    unscheduled,
    byDate,
    dueByStage,
    scheduledByStage,
    totalByStage,
    dueByDiscipline,
  };
}

export function getWeekReviewConflicts(state, weekStartDate) {
  if (!state || !Array.isArray(state.blocks)) return [];
  const weekDays = getWeekDays(weekStartDate);
  const weekSet = new Set(weekDays.map((d) => d.iso));
  const reviewBlocks = state.blocks.filter((b) => b.isReviewBlock && weekSet.has(b.date));
  if (reviewBlocks.length === 0) return [];

  const conflicts = [];
  for (const rev of reviewBlocks) {
    const overlapping = state.blocks.filter(
      (b) =>
        b.id !== rev.id &&
        b.date === rev.date &&
        b.startSlot < rev.endSlot &&
        b.endSlot > rev.startSlot,
    );
    for (const blk of overlapping) {
      conflicts.push({
        blockId: blk.id,
        blockTitle: blk.title || 'Bloco agendado',
        date: blk.date,
        blockRange: `${slotToTime(blk.startSlot)}–${slotToTime(blk.endSlot)}`,
        reviewBlockId: rev.id,
        reviewRange: `${slotToTime(rev.startSlot)}–${slotToTime(rev.endSlot)}`,
      });
    }
  }
  return conflicts;
}

/**
 * Persists an initial FSRS card into state.moduleReviews for any module stage
 * that is already 100% completed in progress but doesn't have a stored card yet,
 * so its dueDate stays fixed instead of sliding day-by-day (fixes R2).
 */
export function persistCompletedStageCards(state, { todayIso = getLocalTodayIso() } = {}) {
  if (!state || typeof state !== 'object') return false;
  const { pauseAprendendo } = getReviewScheduleSettings(state);
  let mutated = false;
  for (const disc of ANPEC_DISCIPLINES) {
    for (const mod of disc.modules) {
      for (const stg of REVIEW_STAGE_LIST) {
        if (pauseAprendendo && stg === REVIEW_STAGES.APRENDENDO) continue;
        if (!moduleHasReviewStage(mod, stg)) continue;
        const init = ensureModuleStageFsrsOnProgress(state, mod.id, stg, { todayIso });
        if (init?.created) mutated = true;
      }
    }
  }
  return mutated;
}

/**
 * Ensures each current/future week has a dedicated half-workday (4h) Review block
 * on the weekly grid, linked to that week's due FSRS modules.
 * The review block takes priority over the user's configured review time window:
 * any overlapping block is moved to the immediately following time window if free;
 * if that next window is already occupied (or exceeds endHour), both blocks remain
 * intact and a conflict is returned so the user is alerted to adjust manually.
 */
export function syncWeeklyReviewBlock(state, weekStartDate, { forceRecreate = false, todayIso = getLocalTodayIso() } = {}) {
  const emptyResult = { changed: false, shifted: [], conflicts: [] };
  if (!state || !Array.isArray(state.blocks)) return emptyResult;
  const persistedAnyCard = persistCompletedStageCards(state, { todayIso });
  const sched = getReviewScheduleSettings(state);
  const weekDays = getWeekDays(weekStartDate);
  const weekIso = weekDays[0].iso;
  const weekEndIso = weekDays[6].iso;

  if (!sched.enabled) return { ...emptyResult, changed: persistedAnyCard };
  if (weekEndIso < todayIso) return { ...emptyResult, changed: persistedAnyCard };

  const dismissed = Array.isArray(state.settings?.dismissedReviewWeeks)
    ? state.settings.dismissedReviewWeeks
    : [];
  if (!forceRecreate && dismissed.includes(weekIso)) {
    return { ...emptyResult, changed: persistedAnyCard };
  }

  const blockId = `blk-rev-${weekIso}`;
  const weekSet = new Set(weekDays.map((d) => d.iso));
  const queue = computeFsrsQueue(state, { stage: 'all', disciplineId: 'all', todayIso });

  // Collect FSRS module-stage reviews due within this week (or overdue if viewing current week)
  const weekReviews = [];
  const seenKeys = new Set();
  for (const day of weekDays) {
    const list = queue.byDate.get(day.iso);
    if (list && list.length > 0) {
      for (const r of list) {
        if (!seenKeys.has(r.reviewKey)) {
          seenKeys.add(r.reviewKey);
          weekReviews.push(r);
        }
      }
    }
  }

  // Deduplicate modules for block entries (itemIds: [] keeps the weekly block clean)
  const entryMap = new Map();
  for (const r of weekReviews) {
    if (!entryMap.has(r.moduleId)) {
      entryMap.set(r.moduleId, { disciplineId: r.disc.id, moduleId: r.mod.id, itemIds: [] });
    }
  }
  const autoEntries = Array.from(entryMap.values()).slice(0, 6);

  const stageCounts = { aprendendo: 0, praticando_l1: 0, praticando_l2: 0 };
  for (const r of weekReviews) stageCounts[r.stage] += 1;
  const breakdownParts = [];
  if (stageCounts.aprendendo > 0) breakdownParts.push(`${stageCounts.aprendendo} Aprendendo`);
  if (stageCounts.praticando_l1 > 0) breakdownParts.push(`${stageCounts.praticando_l1} Lista 1`);
  if (stageCounts.praticando_l2 > 0) breakdownParts.push(`${stageCounts.praticando_l2} Lista 2`);

  const baseAutoNotes =
    weekReviews.length > 0
      ? `Meio período reservado para revisão FSRS (${breakdownParts.join(' · ')} na semana). Arraste ou edite para ajustar ao seu horário.`
      : sched.pauseAprendendo
        ? 'Meio período reservado para revisões de Praticando (Lista 1 e Lista 2). Revisões do Aprendendo estão pausadas.'
        : 'Meio período reservado para revisões de módulos (FSRS). Comece pela etapa Aprendendo (sem listas do Praticando) e adicione Lista 1 e Lista 2 quando chegar nessas etapas.';

  const stagesByModId = new Map();
  for (const r of weekReviews) {
    if (!stagesByModId.has(r.moduleId)) stagesByModId.set(r.moduleId, []);
    stagesByModId.get(r.moduleId).push(r.stage);
  }

  const buildReviewQuestionsNoteSuffix = (entriesList) => {
    const parts = [];
    for (const en of entriesList || []) {
      const stagesForMod = stagesByModId.get(en.moduleId);
      let flagged = [];
      if (Array.isArray(stagesForMod) && stagesForMod.length > 0) {
        const seenQ = new Set();
        for (const stg of stagesForMod) {
          for (const q of getModuleReviewQuestions(state, en.disciplineId, en.moduleId, stg)) {
            if (!seenQ.has(q.id)) {
              seenQ.add(q.id);
              flagged.push(q);
            }
          }
        }
      } else {
        flagged = getModuleReviewQuestions(state, en.disciplineId, en.moduleId);
      }
      if (flagged.length === 0) continue;
      const d = getDisciplineById(en.disciplineId);
      const m = getModuleById(en.disciplineId, en.moduleId);
      const refs = Array.from(new Set(flagged.map((q) => q.questionRef))).slice(0, 8);
      parts.push(`${d?.shortName || en.disciplineId} (${m?.name || en.moduleId}): ${refs.join(', ')}`);
    }
    return parts.length > 0 ? `\nQuestões para revisitar: ${parts.join(' · ')}` : '';
  };

  const autoNotes = `${baseAutoNotes}${buildReviewQuestionsNoteSuffix(autoEntries)}`;

  const existing = state.blocks.find((b) => b.id === blockId || (b.isReviewBlock && weekSet.has(b.date)));

  if (existing) {
    let changed = persistedAnyCard;
    let shifted = [];
    let conflicts = [];

    if (!existing.userAdjusted) {
      const targetDayIdx = resolvePreferredReviewWeekday(sched, weekDays, queue.byDate);
      const targetDate = weekDays[targetDayIdx].iso;
      const { startSlot, endSlot } = getPreferredReviewSlots(sched.shift);

      if (existing.date !== targetDate || existing.startSlot !== startSlot || existing.endSlot !== endSlot) {
        existing.date = targetDate;
        existing.startSlot = startSlot;
        existing.endSlot = endSlot;
        changed = true;
      }
      // Preserve existing entries when a week currently has no due reviews (fixes R3)
      const existingHasEntries = Array.isArray(existing.entries) && existing.entries.length > 0;
      if (autoEntries.length > 0 && JSON.stringify(existing.entries || []) !== JSON.stringify(autoEntries)) {
        existing.entries = autoEntries;
        changed = true;
      }
      if (!existing.notes || existing.notes.startsWith('Meio período reservado para revisão')) {
        if ((autoEntries.length > 0 || !existingHasEntries) && existing.notes !== autoNotes) {
          existing.notes = autoNotes;
          changed = true;
        }
      }

      const resolution = displaceOverlappingBlocksForReview(state, existing);
      shifted = resolution.shifted;
      conflicts = resolution.conflicts;
      if (shifted.length > 0) changed = true;
    } else {
      // Manual adjustment (Item 6): preserve user's chosen date, time, and custom notes,
      // while still refreshing the week's module entries when due reviews exist (Item 3).
      const existingHasEntries = Array.isArray(existing.entries) && existing.entries.length > 0;
      if (autoEntries.length > 0 && JSON.stringify(existing.entries || []) !== JSON.stringify(autoEntries)) {
        existing.entries = autoEntries;
        changed = true;
      }
      if (!existing.notes || existing.notes.startsWith('Meio período reservado para revisão')) {
        if ((autoEntries.length > 0 || !existingHasEntries) && existing.notes !== autoNotes) {
          existing.notes = autoNotes;
          changed = true;
        }
      }
      conflicts = getWeekReviewConflicts(state, weekStartDate);
    }

    return { changed, shifted, conflicts };
  }

  // Item 4: Only create a weekly review block when at least 1 review is due in this week
  if (weekReviews.length === 0) {
    let clearedDismissal = false;
    if (forceRecreate && Array.isArray(state.settings?.dismissedReviewWeeks)) {
      const beforeLen = state.settings.dismissedReviewWeeks.length;
      state.settings.dismissedReviewWeeks = state.settings.dismissedReviewWeeks.filter((w) => w !== weekIso);
      clearedDismissal = state.settings.dismissedReviewWeeks.length !== beforeLen;
    }
    return { changed: persistedAnyCard || clearedDismissal, shifted: [], conflicts: [] };
  }

  const targetDayIdx = resolvePreferredReviewWeekday(sched, weekDays, queue.byDate);
  const targetDate = weekDays[targetDayIdx].iso;
  const { startSlot, endSlot } = getPreferredReviewSlots(sched.shift);

  const createdBlock = {
    id: blockId,
    kind: 'study',
    isReviewBlock: true,
    userAdjusted: false,
    date: targetDate,
    startSlot,
    endSlot,
    title: 'Revisão ANPEC (FSRS)',
    notes: autoNotes,
    actualMinutes: 0,
    entries: autoEntries,
  };
  state.blocks.push(createdBlock);

  const resolution = displaceOverlappingBlocksForReview(state, createdBlock);

  if (forceRecreate && Array.isArray(state.settings?.dismissedReviewWeeks)) {
    state.settings.dismissedReviewWeeks = state.settings.dismissedReviewWeeks.filter((w) => w !== weekIso);
  }
  return {
    changed: true,
    shifted: resolution.shifted,
    conflicts: resolution.conflicts,
  };
}

function resolvePreferredReviewWeekday(sched, weekDays, byDate) {
  if (sched.weekdayIndex === 'auto') {
    // Item 5: Include all 7 days (Mon–Sun) when choosing the day with the most due reviews
    let bestIdx = 4; // Friday fallback when tied at 0
    let bestCount = 0;
    for (let i = 0; i < 7; i += 1) {
      const count = (byDate.get(weekDays[i].iso) || []).length;
      if (count > bestCount) {
        bestCount = count;
        bestIdx = i;
      }
    }
    return bestIdx;
  }
  return Math.max(0, Math.min(6, Number(sched.weekdayIndex ?? 4)));
}

function getPreferredReviewSlots(preferredShift) {
  if (preferredShift === 'morning') {
    return { startSlot: 32, endSlot: 48 }; // 08:00–12:00 (4h)
  }
  return { startSlot: 56, endSlot: 72 }; // 14:00–18:00 (4h)
}

function displaceOverlappingBlocksForReview(state, reviewBlock) {
  const maxSlot = Math.min(96, Math.max(4, Number(state.settings?.endHour ?? 23) * 4));
  const overlapping = state.blocks
    .filter(
      (b) =>
        b.id !== reviewBlock.id &&
        b.date === reviewBlock.date &&
        b.startSlot < reviewBlock.endSlot &&
        b.endSlot > reviewBlock.startSlot,
    )
    .sort((a, b) => a.startSlot - b.startSlot || a.endSlot - b.endSlot);

  if (overlapping.length === 0) {
    return { shifted: [], conflicts: [] };
  }

  // Fixed-point virtual allocation (fixes R1):
  // Ignore still-movable overlapping blocks when testing next-slot occupancy so two overlapping
  // blocks can shift cleanly in sequence, while ensuring no shifted block ever collides with
  // a fixed block or with an unmovable conflicting block that stays at its original slot.
  let movable = [...overlapping];
  const unmovableSet = new Set();
  let finalPlacements = new Map();

  for (;;) {
    const movableIdSet = new Set(movable.map((b) => b.id));
    const anchored = state.blocks.filter(
      (b) =>
        b.id !== reviewBlock.id &&
        b.date === reviewBlock.date &&
        !movableIdSet.has(b.id),
    );

    const placements = new Map();
    const newlyFailed = [];
    let cursor = reviewBlock.endSlot;

    for (const blk of movable) {
      const duration = Math.max(1, blk.endSlot - blk.startSlot);
      const nextStart = cursor;
      const nextEnd = nextStart + duration;
      const fitsInDay = nextEnd <= maxSlot;
      const collidesWithAnchored =
        !fitsInDay ||
        anchored.some((other) => other.startSlot < nextEnd && other.endSlot > nextStart);

      if (!collidesWithAnchored) {
        placements.set(blk.id, { nextStart, nextEnd });
        cursor = nextEnd;
      } else {
        newlyFailed.push(blk.id);
      }
    }

    if (newlyFailed.length === 0) {
      finalPlacements = placements;
      break;
    }

    for (const id of newlyFailed) unmovableSet.add(id);
    movable = movable.filter((b) => !unmovableSet.has(b.id));
    if (movable.length === 0) {
      finalPlacements = new Map();
      break;
    }
  }

  const shifted = [];
  const conflicts = [];

  for (const blk of overlapping) {
    const move = finalPlacements.get(blk.id);
    if (move) {
      const fromRange = `${slotToTime(blk.startSlot)}–${slotToTime(blk.endSlot)}`;
      const toRange = `${slotToTime(move.nextStart)}–${slotToTime(move.nextEnd)}`;
      blk.startSlot = move.nextStart;
      blk.endSlot = move.nextEnd;
      shifted.push({
        blockId: blk.id,
        blockTitle: blk.title || 'Bloco agendado',
        date: blk.date,
        fromRange,
        toRange,
      });
    } else {
      conflicts.push({
        blockId: blk.id,
        blockTitle: blk.title || 'Bloco agendado',
        date: blk.date,
        blockRange: `${slotToTime(blk.startSlot)}–${slotToTime(blk.endSlot)}`,
        reviewBlockId: reviewBlock.id,
        reviewRange: `${slotToTime(reviewBlock.startSlot)}–${slotToTime(reviewBlock.endSlot)}`,
      });
    }
  }

  return { shifted, conflicts };
}
