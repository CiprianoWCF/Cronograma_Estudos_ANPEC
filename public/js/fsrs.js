/**
 * FSRS-5 (Free Spaced Repetition Scheduler) — Pure JavaScript implementation
 * Based on the open-source open-spaced-repetition FSRS-5 algorithm, with initial
 * stabilities calibrated for complete study modules (3 / 7 / 14 / 30 days at 90%
 * target retention) rather than short 10-second flashcards.
 * Ratings: 1 = Muito difícil (Again), 2 = Difícil (Hard), 3 = Médio (Good), 4 = Fácil (Easy)
 */

export const FSRS_RATINGS = Object.freeze({
  AGAIN: 1,
  HARD: 2,
  GOOD: 3,
  EASY: 4,
});

// Initial stabilities w[0..3] calibrated for complete ANPEC modules (3, 7, 14, 30 days at R=90%);
// dynamics weights w[4..18] preserve the official open-source FSRS-5 forgetting/stability curve.
export const FSRS_DEFAULT_WEIGHTS = Object.freeze([
  3.0, 7.0, 14.0, 30.0,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621,
]);

const DECAY = -0.5;
const FACTOR = 19 / 81;
const MIN_STABILITY = 0.5;
const MIN_INTERVAL_DAYS = 2;
const LAPSE_MIN_DAYS = 3;
const LAPSE_MAX_DAYS = 5;
const MAX_INTERVAL_DAYS = 365;

const RATING_ALIASES = new Map([
  ['1', 1],
  ['again', 1],
  ['esqueci', 1],
  ['errei', 1],
  ['muito_dificil', 1],
  ['muito dificil', 1],
  ['muito difícil', 1],
  ['2', 2],
  ['hard', 2],
  ['dificil', 2],
  ['difícil', 2],
  ['3', 3],
  ['good', 3],
  ['bom', 3],
  ['medio', 3],
  ['médio', 3],
  ['media', 3],
  ['média', 3],
  ['4', 4],
  ['easy', 4],
  ['facil', 4],
  ['fácil', 4],
]);

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function normalizeFsrsRating(input) {
  if (typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 4) {
    return input;
  }
  const key = String(input ?? '').trim().toLowerCase();
  return RATING_ALIASES.get(key) || null;
}

export function getLocalTodayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateLocal(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

export function addDaysIso(iso, days) {
  const base = parseIsoDateLocal(iso) || new Date();
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Math.round(days));
  return getLocalTodayIso(next);
}

export function diffDaysIso(fromIso, toIso) {
  const a = parseIsoDateLocal(fromIso);
  const b = parseIsoDateLocal(toIso);
  if (!a || !b) return 0;
  const msPerDay = 86400000;
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / msPerDay);
}

function initStability(rating, w = FSRS_DEFAULT_WEIGHTS) {
  return Math.max(MIN_STABILITY, w[rating - 1]);
}

function initDifficulty(rating, w = FSRS_DEFAULT_WEIGHTS) {
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

function nextDifficulty(d, rating, w = FSRS_DEFAULT_WEIGHTS) {
  const deltaD = -w[6] * (rating - 3);
  const damped = d + deltaD * ((10 - d) / 9);
  const meanReverted = w[7] * initDifficulty(4, w) + (1 - w[7]) * damped;
  return clamp(meanReverted, 1, 10);
}

function nextRecallStability(d, s, r, rating, w = FSRS_DEFAULT_WEIGHTS) {
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  const growth =
    Math.exp(w[8]) *
    (11 - d) *
    Math.pow(Math.max(MIN_STABILITY, s), -w[9]) *
    (Math.exp((1 - r) * w[10]) - 1) *
    hardPenalty *
    easyBonus;
  return Math.max(MIN_STABILITY, s * (1 + growth));
}

function nextForgetStability(d, s, r, w = FSRS_DEFAULT_WEIGHTS) {
  const nextS =
    w[11] *
    Math.pow(d, -w[12]) *
    (Math.pow(s + 1, w[13]) - 1) *
    Math.exp((1 - r) * w[14]);
  return Math.max(MIN_STABILITY, Math.min(s, nextS));
}

function sameDayStability(s, rating, w = FSRS_DEFAULT_WEIGHTS) {
  return Math.max(MIN_STABILITY, s * Math.exp(w[17] * (rating - 3 + w[18])));
}

export function computeRetrievability(srs, todayIso = getLocalTodayIso()) {
  if (!srs || typeof srs !== 'object') return 1;
  const stability = Math.max(MIN_STABILITY, Number(srs.stability || 0));
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const lastIso = srs.lastReview || srs.dueDate || todayIso;
  const elapsedDays = Math.max(0, diffDaysIso(lastIso, todayIso));
  if (elapsedDays === 0) return 1;
  return clamp(Math.pow(1 + (FACTOR * elapsedDays) / stability, DECAY), 0, 1);
}

export function computeIntervalDays(stability, desiredRetention = 0.9) {
  const r = clamp(Number(desiredRetention) || 0.9, 0.75, 0.97);
  const s = Math.max(MIN_STABILITY, Number(stability) || MIN_STABILITY);
  const raw = (s / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
  return clamp(Math.round(raw), MIN_INTERVAL_DAYS, MAX_INTERVAL_DAYS);
}

export function formatIntervalLabel(days) {
  const d = Math.max(1, Math.round(Number(days) || 1));
  if (d === 1) return '1 dia';
  if (d < 60) return `${d} dias`;
  const months = Math.round(d / 30);
  return months === 1 ? '1 mês' : `${months} meses`;
}

export function createInitialFsrsCard({
  todayIso = getLocalTodayIso(),
  retention = 0.9,
  initialRating = FSRS_RATINGS.GOOD,
  dueImmediately = false,
} = {}) {
  const rating = normalizeFsrsRating(initialRating) || FSRS_RATINGS.GOOD;
  const stability = Number(initStability(rating).toFixed(3));
  const difficulty = Number(initDifficulty(rating).toFixed(3));
  const intervalDays = dueImmediately ? 0 : computeIntervalDays(stability, retention);
  return {
    stability,
    difficulty,
    reps: 1,
    lapses: 0,
    lastReview: todayIso,
    dueDate: dueImmediately ? todayIso : addDaysIso(todayIso, intervalDays),
    lastRating: rating,
  };
}

export function applyFsrsReview(
  existingSrs,
  ratingInput,
  { todayIso = getLocalTodayIso(), retention = 0.9, weights = FSRS_DEFAULT_WEIGHTS } = {},
) {
  const rating = normalizeFsrsRating(ratingInput);
  if (!rating) {
    throw new Error('Nota FSRS inválida. Use 1 (Esqueci), 2 (Difícil), 3 (Bom) ou 4 (Fácil).');
  }

  const prevReps = Number(existingSrs?.reps || 0);
  const prevLapses = Number(existingSrs?.lapses || 0);

  if (!existingSrs || prevReps <= 0 || !Number.isFinite(Number(existingSrs.stability))) {
    const s = initStability(rating, weights);
    const d = initDifficulty(rating, weights);
    const intervalDays = computeIntervalDays(s, retention);
    return {
      stability: Number(s.toFixed(3)),
      difficulty: Number(d.toFixed(3)),
      reps: 1,
      lapses: rating === 1 ? 1 : 0,
      lastReview: todayIso,
      dueDate: addDaysIso(todayIso, intervalDays),
      lastRating: rating,
      intervalDays,
    };
  }

  const prevS = Math.max(MIN_STABILITY, Number(existingSrs.stability));
  const prevD = clamp(Number(existingSrs.difficulty || 5), 1, 10);
  const elapsedDays = Math.max(0, diffDaysIso(existingSrs.lastReview || todayIso, todayIso));
  const r = computeRetrievability(existingSrs, todayIso);

  const nextD = nextDifficulty(prevD, rating, weights);
  let nextS;
  if (elapsedDays === 0) {
    nextS = sameDayStability(prevS, rating, weights);
  } else if (rating === 1) {
    nextS = nextForgetStability(prevD, prevS, r, weights);
  } else {
    nextS = nextRecallStability(prevD, prevS, r, rating, weights);
  }

  let intervalDays = computeIntervalDays(nextS, retention);
  if (rating === 1) {
    const lapseMin = retention >= 0.94 ? MIN_INTERVAL_DAYS : LAPSE_MIN_DAYS;
    const lapseMax = retention <= 0.86 ? 7 : LAPSE_MAX_DAYS;
    intervalDays = clamp(intervalDays, lapseMin, lapseMax);
    nextS = Math.max(nextS, intervalDays);
  } else if (rating === 2) {
    const lapseCeiling = retention <= 0.86 ? 7 : LAPSE_MAX_DAYS;
    const hardFloor = Math.max(lapseCeiling + 1, Math.round(prevS * 0.85));
    const hardCap = Math.max(hardFloor, Math.round(prevS * 1.25));
    intervalDays = clamp(intervalDays, hardFloor, hardCap);
  } else if (rating === 3) {
    const hardSim = applyFsrsReview(existingSrs, 2, { todayIso, retention, weights });
    intervalDays = Math.max(intervalDays, hardSim.intervalDays + 1);
  } else if (rating === 4) {
    const goodSim = applyFsrsReview(existingSrs, 3, { todayIso, retention, weights });
    intervalDays = Math.max(intervalDays, goodSim.intervalDays + 2);
  }
  intervalDays = clamp(intervalDays, MIN_INTERVAL_DAYS, MAX_INTERVAL_DAYS);

  return {
    stability: Number(nextS.toFixed(3)),
    difficulty: Number(nextD.toFixed(3)),
    reps: prevReps + 1,
    lapses: prevLapses + (rating === 1 ? 1 : 0),
    lastReview: todayIso,
    dueDate: addDaysIso(todayIso, intervalDays),
    lastRating: rating,
    intervalDays,
  };
}

export function previewFsrsRatings(existingSrs, opts = {}) {
  const out = {};
  for (const rating of [1, 2, 3, 4]) {
    const sim = applyFsrsReview(existingSrs, rating, opts);
    out[rating] = {
      rating,
      intervalDays: sim.intervalDays,
      dueDate: sim.dueDate,
      label: formatIntervalLabel(sim.intervalDays),
    };
  }
  return out;
}
