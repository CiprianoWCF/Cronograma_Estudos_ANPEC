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

export function computeAnpecMetrics(state) {
  const strategy = state.settings?.strategy || 'extensivo';
  const weeklyActivitiesGoal = Number(state.settings?.weeklyActivitiesGoal ?? 100);
  const weeklyQuestionsGoal = Number(state.settings?.weeklyQuestionsGoal ?? 100);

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

  return {
    strategy,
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
    bucket[discId] = current - take;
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
  let totalMinutes = 0;

  for (const block of state.blocks || []) {
    if (block.kind === 'personal') continue;
    if (weekDateSet && !weekDateSet.has(block.date)) continue;

    const mins = source === 'actual' ? Math.max(0, Number(block.actualMinutes || 0)) : getBlockPlannedMinutes(block);
    if (mins <= 0) continue;

    const entries = Array.isArray(block.entries) ? block.entries : [];
    if (entries.length === 0) continue;

    const share = mins / entries.length;
    for (const en of entries) {
      if (minsMap.has(en.disciplineId)) {
        minsMap.set(en.disciplineId, minsMap.get(en.disciplineId) + share);
        totalMinutes += share;
      }
    }
  }

  const slices = ANPEC_DISCIPLINES.map((disc) => {
    const minutes = minsMap.get(disc.id) || 0;
    const sw = getSwatch(disc.colorKey);
    const pct = totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0;
    return { disc, color: sw.color, minutes, pct };
  });

  return { totalMinutes, slices };
}

export function computeWeekSummary(state, weekStart) {
  const weekDateSet = new Set(getWeekDays(weekStart).map((d) => d.iso));
  const weekBlocks = (state.blocks || []).filter((b) => weekDateSet.has(b.date));

  let plannedStudyMins = 0;
  let actualStudyMins = 0;
  let plannedPersonalMins = 0;
  const weekDiscMins = new Map(ANPEC_DISCIPLINES.map((d) => [d.id, { planned: 0, actual: 0 }]));

  for (const block of weekBlocks) {
    const planned = getBlockPlannedMinutes(block);
    const actual = Number(block.actualMinutes || 0);
    if (block.kind === 'personal') {
      plannedPersonalMins += planned;
    } else {
      plannedStudyMins += planned;
      actualStudyMins += actual;
      const entries = Array.isArray(block.entries) ? block.entries : [];
      if (entries.length > 0) {
        const shareP = planned / entries.length;
        const shareA = actual / entries.length;
        for (const en of entries) {
          const row = weekDiscMins.get(en.disciplineId);
          if (row) {
            row.planned += shareP;
            row.actual += shareA;
          }
        }
      }
    }
  }

  return { plannedStudyMins, actualStudyMins, plannedPersonalMins, weekDiscMins };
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
    (Number.isInteger(raw.weekdayIndex) && raw.weekdayIndex >= 0 && raw.weekdayIndex <= 4)
      ? raw.weekdayIndex
      : DEFAULT_REVIEW_SCHEDULE.weekdayIndex;
  const shift = raw.shift === 'morning' || raw.shift === 'afternoon' ? raw.shift : DEFAULT_REVIEW_SCHEDULE.shift;
  const retention =
    Number.isFinite(Number(raw.retention)) && Number(raw.retention) >= 0.8 && Number(raw.retention) <= 0.97
      ? Number(raw.retention)
      : DEFAULT_REVIEW_SCHEDULE.retention;
  return { enabled, weekdayIndex, shift, retention };
}

export function getModuleCompletionStats(state, mod, strategy = 'extensivo') {
  let aprendendoTotal = 0;
  let aprendendoDone = 0;
  let praticandoTotal = 0;
  let praticandoDone = 0;
  let maxPriority = 1;
  let hasNeedsReview = false;

  for (const item of getAllModuleItems(mod)) {
    const prog = getItemProgress(state, item);
    if (prog.needsReview) hasNeedsReview = true;
    const prio = getItemPriority(item, strategy);
    if (prio > maxPriority) maxPriority = prio;
    if (!prog.included) continue;
    if (item.phase === 'aprendendo') {
      aprendendoTotal += item.totalCount;
      aprendendoDone += prog.doneCount;
    } else {
      praticandoTotal += item.totalCount;
      praticandoDone += prog.doneCount;
    }
  }

  const includedTotal = aprendendoTotal + praticandoTotal;
  const doneTotal = aprendendoDone + praticandoDone;
  const pct = includedTotal > 0 ? Math.round((doneTotal / includedTotal) * 100) : 0;
  const isComplete = includedTotal > 0 && doneTotal >= includedTotal;

  return {
    aprendendoTotal,
    aprendendoDone,
    praticandoTotal,
    praticandoDone,
    includedTotal,
    doneTotal,
    pct,
    isComplete,
    hasNeedsReview,
    priority: maxPriority,
  };
}

export function getModuleReviewCard(state, moduleId) {
  const card = state?.moduleReviews?.[moduleId];
  return card && typeof card === 'object' && card.dueDate ? card : null;
}

export function ensureModuleFsrsOnProgress(state, moduleId, { todayIso = getLocalTodayIso() } = {}) {
  const ref = getModuleRefById(moduleId);
  if (!ref) return null;
  if (!state.moduleReviews || typeof state.moduleReviews !== 'object') {
    state.moduleReviews = {};
  }
  const existing = getModuleReviewCard(state, moduleId);
  if (existing) return { created: false, srs: existing };

  const strategy = state?.settings?.strategy || 'extensivo';
  const stats = getModuleCompletionStats(state, ref.mod, strategy);
  if (!stats.isComplete) return null;

  const { retention } = getReviewScheduleSettings(state);
  const initial = createInitialFsrsCard({
    todayIso,
    retention,
    initialRating: FSRS_RATINGS.GOOD,
  });
  state.moduleReviews[moduleId] = { ...initial, lastRating: FSRS_RATINGS.GOOD };
  return { created: true, srs: state.moduleReviews[moduleId], disc: ref.disc, mod: ref.mod };
}

export function reviewModuleWithFsrs(state, moduleId, rating, { todayIso = getLocalTodayIso() } = {}) {
  const ref = getModuleRefById(moduleId);
  if (!ref) return null;
  if (!state.moduleReviews || typeof state.moduleReviews !== 'object') {
    state.moduleReviews = {};
  }
  const { retention } = getReviewScheduleSettings(state);
  const existingSrs = getModuleReviewCard(state, moduleId);
  const updated = applyFsrsReview(existingSrs, rating, { todayIso, retention });
  const { intervalDays, ...persistedSrs } = updated;
  state.moduleReviews[moduleId] = {
    ...persistedSrs,
    lastRating: rating,
  };
  return { ...updated, intervalDays, disc: ref.disc, mod: ref.mod };
}

export function removeModuleFromFsrs(state, moduleId) {
  if (!state?.moduleReviews || typeof state.moduleReviews !== 'object') return false;
  if (!Object.prototype.hasOwnProperty.call(state.moduleReviews, moduleId)) return false;
  delete state.moduleReviews[moduleId];
  return true;
}

export function computeFsrsQueue(state, { disciplineId = 'all', todayIso = getLocalTodayIso() } = {}) {
  const strategy = state?.settings?.strategy || 'extensivo';
  const { retention } = getReviewScheduleSettings(state);
  const questionLogs = Array.isArray(state?.questionLogs) ? state.questionLogs : [];

  // Count difficult & medium questions per module for lightweight context
  const moduleDiffCounts = new Map();
  for (const q of questionLogs) {
    if (!q || (q.difficulty !== 'dificil' && q.difficulty !== 'media')) continue;
    const key = `${q.disciplineId}:${q.moduleId}`;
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
  const dueByDiscipline = { all: 0 };
  const scheduledByDiscipline = { all: 0 };
  let totalModules = 0;
  let totalScheduled = 0;
  let retrievabilitySum = 0;

  for (const disc of ANPEC_DISCIPLINES) {
    dueByDiscipline[disc.id] = 0;
    scheduledByDiscipline[disc.id] = 0;
    const sw = getSwatch(disc.colorKey);

    for (const mod of disc.modules) {
      totalModules += 1;
      const completion = getModuleCompletionStats(state, mod, strategy);
      const storedSrs = getModuleReviewCard(state, mod.id);
      const hasStoredSrs = Boolean(storedSrs);
      const shouldTrack = hasStoredSrs || completion.isComplete;
      const diffCounts = moduleDiffCounts.get(`${disc.id}:${mod.id}`) || { hard: 0, medium: 0 };
      const previews = previewFsrsRatings(hasStoredSrs ? storedSrs : null, { todayIso, retention });

      if (!shouldTrack) {
        if (disciplineId === 'all' || disciplineId === disc.id) {
          unscheduled.push({
            moduleId: mod.id,
            disc,
            mod,
            color: sw.color,
            completion,
            priority: completion.priority,
            previews,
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

      scheduledByDiscipline.all += 1;
      scheduledByDiscipline[disc.id] += 1;
      if (status === 'overdue' || status === 'today') {
        dueByDiscipline.all += 1;
        dueByDiscipline[disc.id] += 1;
      }

      if (disciplineId !== 'all' && disciplineId !== disc.id) continue;

      const entry = {
        moduleId: mod.id,
        disc,
        mod,
        color: sw.color,
        completion,
        priority: completion.priority,
        srs: effectiveSrs,
        hasStoredSrs,
        dueDate,
        daysUntilDue,
        retrievability,
        retrievabilityPct,
        status,
        previews,
        hardCount: diffCounts.hard,
        mediumCount: diffCounts.medium,
      };

      totalScheduled += 1;
      retrievabilitySum += retrievability;

      if (status === 'overdue') overdue.push(entry);
      else if (status === 'today') today.push(entry);
      else if (status === 'upcoming') upcoming7.push(entry);
      else later.push(entry);

      // Calendar date mapping: overdue modules accumulate onto today so they are immediately visible
      const calendarDate = daysUntilDue < 0 ? todayIso : dueDate;
      if (!byDate.has(calendarDate)) byDate.set(calendarDate, []);
      byDate.get(calendarDate).push(entry);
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

  return {
    todayIso,
    retention,
    totalModules,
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
    dueByDiscipline,
    scheduledByDiscipline,
  };
}

/**
 * Ensures each current/future week has a dedicated half-workday (4h) Review block
 * on the weekly grid, linked to that week's due FSRS modules, while NEVER overriding
 * manual user positioning/edits or recreating a block the user explicitly deleted.
 */
export function syncWeeklyReviewBlock(state, weekStartDate, { forceRecreate = false } = {}) {
  if (!state || !Array.isArray(state.blocks)) return false;
  const sched = getReviewScheduleSettings(state);
  const weekDays = getWeekDays(weekStartDate);
  const weekIso = weekDays[0].iso;
  const weekEndIso = weekDays[6].iso;
  const todayIso = getLocalTodayIso();

  if (!sched.enabled) return false;
  if (weekEndIso < todayIso) return false;

  const dismissed = Array.isArray(state.settings?.dismissedReviewWeeks)
    ? state.settings.dismissedReviewWeeks
    : [];
  if (!forceRecreate && dismissed.includes(weekIso)) return false;

  const blockId = `blk-rev-${weekIso}`;
  const weekSet = new Set(weekDays.map((d) => d.iso));
  const queue = computeFsrsQueue(state, { disciplineId: 'all', todayIso });

  // Collect FSRS modules due within this week (or overdue if viewing current week)
  const weekReviewModules = [];
  const seenModIds = new Set();
  for (const day of weekDays) {
    const list = queue.byDate.get(day.iso);
    if (list && list.length > 0) {
      for (const r of list) {
        if (!seenModIds.has(r.moduleId)) {
          seenModIds.add(r.moduleId);
          weekReviewModules.push(r);
        }
      }
    }
  }

  // Link complete modules (itemIds: []) so the weekly block stays clean and module-focused
  const autoEntries = weekReviewModules.slice(0, 6).map((r) => ({
    disciplineId: r.disc.id,
    moduleId: r.mod.id,
    itemIds: [],
  }));

  const autoNotes =
    weekReviewModules.length > 0
      ? `Meio período reservado para revisão de módulos (${weekReviewModules.length} ${weekReviewModules.length === 1 ? 'módulo previsto' : 'módulos previstos'} na semana). Arraste ou edite para ajustar ao seu horário.`
      : 'Meio período reservado para revisões de módulos (FSRS). Informe a dificuldade geral de um módulo na aba Revisões ou conclua um módulo em Conteúdo para agendar as datas.';

  const existing = state.blocks.find((b) => b.id === blockId || (b.isReviewBlock && weekSet.has(b.date)));

  if (existing) {
    let changed = false;
    if (!existing.userAdjusted) {
      // Only update date/shift automatically if user hasn't manually moved/edited this block
      const targetDayIdx = resolvePreferredReviewWeekday(sched, weekDays, queue.byDate);
      const targetDate = weekDays[targetDayIdx].iso;
      const { startSlot, endSlot } = resolveNonOverlappingReviewSlots(
        state.blocks,
        targetDate,
        sched.shift,
        existing.id,
      );
      if (existing.date !== targetDate || existing.startSlot !== startSlot || existing.endSlot !== endSlot) {
        existing.date = targetDate;
        existing.startSlot = startSlot;
        existing.endSlot = endSlot;
        changed = true;
      }
      if (JSON.stringify(existing.entries || []) !== JSON.stringify(autoEntries)) {
        existing.entries = autoEntries;
        changed = true;
      }
      if (!existing.notes || existing.notes.startsWith('Meio período reservado para revisão')) {
        if (existing.notes !== autoNotes) {
          existing.notes = autoNotes;
          changed = true;
        }
      }
    }
    return changed;
  }

  const targetDayIdx = resolvePreferredReviewWeekday(sched, weekDays, queue.byDate);
  const targetDate = weekDays[targetDayIdx].iso;
  const { startSlot, endSlot } = resolveNonOverlappingReviewSlots(state.blocks, targetDate, sched.shift, null);

  state.blocks.push({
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
  });

  if (forceRecreate && Array.isArray(state.settings?.dismissedReviewWeeks)) {
    state.settings.dismissedReviewWeeks = state.settings.dismissedReviewWeeks.filter((w) => w !== weekIso);
  }
  return true;
}

function resolvePreferredReviewWeekday(sched, weekDays, byDate) {
  if (sched.weekdayIndex === 'auto') {
    let bestIdx = 4; // Friday default
    let bestCount = -1;
    for (let i = 0; i < 5; i += 1) {
      const count = (byDate.get(weekDays[i].iso) || []).length;
      if (count > bestCount) {
        bestCount = count;
        bestIdx = i;
      }
    }
    return bestIdx;
  }
  return Math.max(0, Math.min(4, Number(sched.weekdayIndex ?? 4)));
}

function resolveNonOverlappingReviewSlots(blocks, dateIso, preferredShift, ignoreBlockId) {
  const morning = { startSlot: 32, endSlot: 48 }; // 08:00–12:00 (4h)
  const afternoon = { startSlot: 56, endSlot: 72 }; // 14:00–18:00 (4h)
  const candidates = preferredShift === 'morning' ? [morning, afternoon] : [afternoon, morning];

  const dayBlocks = blocks.filter((b) => b.date === dateIso && b.id !== ignoreBlockId);
  for (const cand of candidates) {
    const overlaps = dayBlocks.some((b) => b.startSlot < cand.endSlot && b.endSlot > cand.startSlot);
    if (!overlaps) return cand;
  }
  return candidates[0];
}
