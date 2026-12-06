import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  ANPEC_DISCIPLINES,
  getDisciplineById,
  getItemRef,
  getModuleById,
  getModuleRefById,
} from '../public/js/anpec-catalog.js';
import {
  normalizeFsrsRating,
  previewFsrsRatings,
} from '../public/js/fsrs.js';
import {
  REVIEW_STAGE_LIST,
  REVIEW_STAGE_META,
  REVIEW_STAGES,
  addDays,
  cleanupOrphanAutoFsrsOnProgressDrop,
  computeAnpecMetrics,
  computeEvolutionSeries,
  computeFsrsQueue,
  computeQuestionDifficultyMetrics,
  computeStudyTimeSlices,
  computeWeekSummary,
  ensureModuleStageFsrsOnProgress,
  getItemReviewStage,
  getModuleReviewCard,
  getModuleStageStats,
  getOrphanReviewQuestions,
  getReviewScheduleSettings,
  getWeekDays,
  getWeekReviewConflicts,
  getWeekStart,
  moduleHasReviewStage,
  normalizeReviewStage,
  parseLocalDate,
  removeModuleFromFsrs,
  reviewModuleWithFsrs,
  syncWeeklyReviewBlock,
  toISODate,
} from '../public/js/state.js';

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_BACKUP_BLOCKS = 10000;
const MAX_BACKUP_QUESTIONS = 20000;
const MAX_BACKUP_PROGRESS_KEYS = 5000;
const MAX_BACKUP_HISTORY_WEEKS = 1000;
const MAX_BACKUP_MODULE_REVIEWS = 500;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const QUESTION_REF_RE = /^(\d{4})\/Q(\d{1,2})$/;
const VALID_PHASES = new Set(['aprendendo', 'praticando']);
const VALID_DISCIPLINE_IDS = new Set(ANPEC_DISCIPLINES.map((d) => d.id));
const ALL_MODULE_IDS = new Set(
  ANPEC_DISCIPLINES.flatMap((d) => d.modules.map((m) => m.id)),
);
const DIFFICULTY_NORMALIZATION = new Map([
  ['facil', 'facil'],
  ['media', 'media'],
  ['medio', 'media'],
  ['dificil', 'dificil'],
]);

const API_SECURITY_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
});

class ApiError extends Error {
  constructor(statusCode, message, extra = null) {
    super(message);
    this.statusCode = statusCode;
    this.extra = extra;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function writeJsonResponse(res, statusCode, body) {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, API_SECURITY_HEADERS);
  res.end(json);
  return json;
}

function summarizeResponse(body, json) {
  if (json.length <= 240) {
    return json.replace(/[\r\n]+/g, ' ');
  }
  if (Array.isArray(body)) {
    return `array(${body.length} items, ${Buffer.byteLength(json, 'utf-8')} bytes)`;
  }
  if (isPlainObject(body)) {
    const keys = Object.keys(body).slice(0, 6).join(',');
    return `object(keys=[${keys}], ${Buffer.byteLength(json, 'utf-8')} bytes)`;
  }
  return `json(${Buffer.byteLength(json, 'utf-8')} bytes)`;
}

function sanitizeLogToken(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ');
}

function createAccessLogger(dataDir) {
  const logFile = path.join(dataDir, 'api-access.log');
  const maxBytes = 1024 * 1024;

  const append = (line) => {
    const cleanLine = `[${new Date().toISOString()}] ${sanitizeLogToken(line)}`;
    console.log(`[Pauta API] ${cleanLine}`);
    try {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      if (fs.existsSync(logFile)) {
        const stat = fs.lstatSync(logFile);
        if (stat.isFile() && stat.size > maxBytes) {
          fs.renameSync(logFile, `${logFile}.old`);
        }
      }
      const isNew = !fs.existsSync(logFile);
      fs.appendFileSync(logFile, `${cleanLine}\n`, { encoding: 'utf-8', mode: 0o600 });
      if (isNew) {
        fs.chmodSync(logFile, 0o600);
      }
    } catch {
      // never fail requests because of access logging
    }
  };

  return { logFile, append };
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentWeekStartIso() {
  const now = new Date();
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = local.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(local.getFullYear(), local.getMonth(), local.getDate() + diff);
  const y = monday.getFullYear();
  const m = String(monday.getMonth() + 1).padStart(2, '0');
  const d = String(monday.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function isTailscaleIpv4(ip) {
  if (typeof ip !== 'string') return false;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n, idx) => !Number.isInteger(n) || n < 0 || n > 255 || String(n) !== parts[idx])) {
    return false;
  }
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127;
}

function isTailscaleIpv6(ip) {
  if (typeof ip !== 'string') return false;
  const normalized = ip.toLowerCase().split('%')[0];
  return normalized.startsWith('fd7a:115c:a1e0:');
}

function formatHostPort(host, port) {
  const cleanHost = String(host || 'unknown');
  if (cleanHost.includes(':') && !cleanHost.startsWith('[')) {
    return `[${cleanHost}]:${port}`;
  }
  return `${cleanHost}:${port}`;
}

export function getBindHosts(hostsOverride = null) {
  const seen = new Set();
  const addHost = (host) => {
    if (typeof host !== 'string') return;
    const trimmed = host.trim();
    if (!trimmed || trimmed === '0.0.0.0' || trimmed === '::') return;
    seen.add(trimmed);
  };

  if (Array.isArray(hostsOverride) && hostsOverride.length > 0) {
    for (const h of hostsOverride) addHost(h);
    if (seen.size === 0) addHost('127.0.0.1');
    return Array.from(seen);
  }

  addHost('127.0.0.1');
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if ((entry.family === 'IPv4' || entry.family === 4) && isTailscaleIpv4(entry.address)) {
        addHost(entry.address);
      } else if ((entry.family === 'IPv6' || entry.family === 6) && isTailscaleIpv6(entry.address)) {
        addHost(entry.address.split('%')[0]);
      }
    }
  }
  return Array.from(seen);
}

export function ensureApiToken(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const tokenFile = path.join(dataDir, 'api-token');

  if (fs.existsSync(tokenFile)) {
    const stat = fs.lstatSync(tokenFile);
    if (!stat.isFile()) {
      throw new Error('Caminho do token da API não é um arquivo regular.');
    }
    fs.chmodSync(tokenFile, 0o600);
    const existing = fs.readFileSync(tokenFile, 'utf-8').trim();
    if (existing.length >= 16) {
      return { token: existing, tokenFile };
    }
  }

  const token = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(tokenFile, `${token}\n`, {
      encoding: 'utf-8',
      mode: 0o600,
      flag: 'wx',
    });
    fs.chmodSync(tokenFile, 0o600);
    return { token, tokenFile };
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      fs.chmodSync(tokenFile, 0o600);
      const existing = fs.readFileSync(tokenFile, 'utf-8').trim();
      if (existing.length >= 16) {
        return { token: existing, tokenFile };
      }
      fs.writeFileSync(tokenFile, `${token}\n`, { encoding: 'utf-8', mode: 0o600 });
      fs.chmodSync(tokenFile, 0o600);
      return { token, tokenFile };
    }
    throw err;
  }
}

function readJsonBody(req, { allowEmpty = false } = {}) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let aborted = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (aborted) return;
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        aborted = true;
        chunks.length = 0;
        req.pause();
        reject(new ApiError(413, 'Corpo da requisição excede o limite de 5MB.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) {
        if (allowEmpty) {
          resolve({});
          return;
        }
        reject(new ApiError(400, 'Corpo JSON vazio ou malformado.'));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ApiError(400, 'Corpo JSON malformado.'));
      }
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function resolveWeekStartParam(rawIso, fieldName = 'weekStartIso') {
  if (rawIso === undefined || rawIso === null || rawIso === '') {
    const start = getWeekStart(new Date());
    return { weekStartDate: start, weekStartIso: toISODate(start) };
  }
  if (!isValidCalendarDate(rawIso)) {
    throw new ApiError(400, `Campo "${fieldName}" inválido. Use o formato AAAA-MM-DD com data válida.`);
  }
  const start = getWeekStart(parseLocalDate(rawIso));
  return { weekStartDate: start, weekStartIso: toISODate(start) };
}

function validateDisciplineAndModule(disciplineId, moduleId) {
  if (typeof disciplineId !== 'string' || !getDisciplineById(disciplineId)) {
    throw new ApiError(400, 'disciplineId inválido. Use: mat, est, micro ou macro.');
  }
  if (typeof moduleId !== 'string' || !ALL_MODULE_IDS.has(moduleId)) {
    throw new ApiError(400, `moduleId "${String(moduleId || '')}" não existe no currículo do app.`);
  }
  if (!getModuleById(disciplineId, moduleId)) {
    throw new ApiError(
      400,
      `Combinação incompatível: moduleId "${moduleId}" não pertence à disciplina "${disciplineId}".`,
    );
  }
}

function validateAndNormalizeQuestion(input, { existing = null, id = null } = {}) {
  if (!isPlainObject(input)) {
    throw new ApiError(400, 'Cada questão deve ser um objeto JSON.');
  }

  const candidate = existing
    ? {
        id: existing.id,
        date: input.date !== undefined ? input.date : existing.date,
        disciplineId: input.disciplineId !== undefined ? input.disciplineId : existing.disciplineId,
        moduleId: input.moduleId !== undefined ? input.moduleId : existing.moduleId,
        phase: input.phase !== undefined ? input.phase : existing.phase,
        questionRef: input.questionRef !== undefined ? input.questionRef : existing.questionRef,
        difficulty: input.difficulty !== undefined ? input.difficulty : existing.difficulty,
        elapsedSeconds:
          input.elapsedSeconds !== undefined ? input.elapsedSeconds : (existing.elapsedSeconds ?? 0),
        ...(input.note !== undefined
          ? { note: input.note }
          : existing.note !== undefined
            ? { note: existing.note }
            : {}),
        ...(input.includeInReview !== undefined
          ? { includeInReview: input.includeInReview }
          : existing.includeInReview !== undefined
            ? { includeInReview: existing.includeInReview }
            : {}),
        ...(input.stage !== undefined
          ? { stage: input.stage }
          : existing.stage !== undefined
            ? { stage: existing.stage }
            : {}),
      }
    : {
        id,
        date: input.date !== undefined ? input.date : getLocalTodayIso(),
        disciplineId: input.disciplineId,
        moduleId: input.moduleId,
        phase: input.phase,
        questionRef: input.questionRef,
        difficulty: input.difficulty,
        elapsedSeconds: input.elapsedSeconds !== undefined ? input.elapsedSeconds : 0,
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.includeInReview !== undefined ? { includeInReview: input.includeInReview } : {}),
        ...(input.stage !== undefined ? { stage: input.stage } : {}),
      };

  if (candidate.stage !== undefined) {
    const normStage = normalizeReviewStage(candidate.stage);
    if (!normStage) {
      throw new ApiError(400, 'Campo "stage" inválido. Use "aprendendo", "praticando_l1" ou "praticando_l2".');
    }
    candidate.stage = normStage;
    if (candidate.phase === undefined) {
      candidate.phase = normStage === REVIEW_STAGES.APRENDENDO ? 'aprendendo' : 'praticando';
    }
  }

  if (!isValidCalendarDate(candidate.date)) {
    throw new ApiError(400, 'Campo "date" inválido. Use o formato AAAA-MM-DD com data válida.');
  }

  validateDisciplineAndModule(candidate.disciplineId, candidate.moduleId);

  if (typeof candidate.phase !== 'string' || !VALID_PHASES.has(candidate.phase)) {
    throw new ApiError(400, 'Campo "phase" inválido. Use "aprendendo" ou "praticando".');
  }

  const qRefMatch = typeof candidate.questionRef === 'string' ? QUESTION_REF_RE.exec(candidate.questionRef) : null;
  if (!qRefMatch) {
    throw new ApiError(400, 'Campo "questionRef" inválido. Use o formato AAAA/Qn com n entre 1 e 15 (ex: 2024/Q9).');
  }
  const qYear = Number(qRefMatch[1]);
  const qNum = Number(qRefMatch[2]);
  if (qYear < 1990 || qYear > 2100 || qNum < 1 || qNum > 15) {
    throw new ApiError(
      400,
      'Campo "questionRef" fora dos limites da ANPEC. Use ano entre 1990 e 2100 e questão entre Q1 e Q15 (ex: 2024/Q9).',
    );
  }

  const normalizedDifficulty =
    typeof candidate.difficulty === 'string'
      ? DIFFICULTY_NORMALIZATION.get(candidate.difficulty)
      : null;
  if (!normalizedDifficulty) {
    throw new ApiError(
      400,
      'Campo "difficulty" inválido. Use sem acento: "facil", "media" (ou "medio") ou "dificil".',
    );
  }
  candidate.difficulty = normalizedDifficulty;

  if (
    !Number.isInteger(candidate.elapsedSeconds) ||
    candidate.elapsedSeconds < 0 ||
    candidate.elapsedSeconds > 86400
  ) {
    throw new ApiError(400, 'Campo "elapsedSeconds" deve ser um inteiro entre 0 e 86400.');
  }

  if (candidate.note !== undefined) {
    if (typeof candidate.note !== 'string' || candidate.note.length > 500) {
      throw new ApiError(400, 'Campo "note" deve ser texto com no máximo 500 caracteres.');
    }
  }
  if (candidate.includeInReview !== undefined && typeof candidate.includeInReview !== 'boolean') {
    throw new ApiError(400, 'Campo "includeInReview" deve ser booleano (true ou false).');
  }

  return candidate;
}

function validateBlockEntries(entries) {
  if (!Array.isArray(entries)) {
    throw new ApiError(400, 'Campo "entries" do bloco deve ser um array.');
  }
  return entries.map((entry, index) => {
    if (!isPlainObject(entry)) {
      throw new ApiError(400, `Entrada inválida em "entries[${index}]".`);
    }
    validateDisciplineAndModule(entry.disciplineId, entry.moduleId);
    if (!Array.isArray(entry.itemIds)) {
      throw new ApiError(400, `Campo "entries[${index}].itemIds" deve ser um array.`);
    }
    for (const itemId of entry.itemIds) {
      if (typeof itemId !== 'string') {
        throw new ApiError(400, `Item inválido em "entries[${index}].itemIds".`);
      }
      const ref = getItemRef(itemId);
      if (!ref || ref.disc.id !== entry.disciplineId || ref.mod.id !== entry.moduleId) {
        throw new ApiError(
          400,
          `Item "${itemId}" em "entries[${index}]" não pertence ao módulo "${entry.moduleId}".`,
        );
      }
    }
    return {
      disciplineId: entry.disciplineId,
      moduleId: entry.moduleId,
      itemIds: [...entry.itemIds],
    };
  });
}

function validateAndNormalizeBlock(input, { existing = null, id = null } = {}) {
  if (!isPlainObject(input)) {
    throw new ApiError(400, 'O bloco deve ser um objeto JSON.');
  }

  if (input.isReviewBlock !== undefined && typeof input.isReviewBlock !== 'boolean') {
    throw new ApiError(400, 'Campo "isReviewBlock" deve ser booleano (true ou false).');
  }
  if (input.userAdjusted !== undefined && typeof input.userAdjusted !== 'boolean') {
    throw new ApiError(400, 'Campo "userAdjusted" deve ser booleano (true ou false).');
  }

  const resolvedIsReviewBlock = existing
    ? input.isReviewBlock !== undefined
      ? input.isReviewBlock
      : Boolean(existing.isReviewBlock)
    : Boolean(input.isReviewBlock);

  const timingOrContentEdited = Boolean(
    existing &&
      ['date', 'startSlot', 'endSlot', 'title', 'notes', 'entries'].some((k) => input[k] !== undefined),
  );
  const resolvedUserAdjusted = existing
    ? input.userAdjusted !== undefined
      ? input.userAdjusted
      : resolvedIsReviewBlock && timingOrContentEdited
        ? true
        : Boolean(existing.userAdjusted)
    : input.userAdjusted !== undefined
      ? input.userAdjusted
      : false;

  const candidate = existing
    ? {
        id: existing.id,
        kind: input.kind !== undefined ? input.kind : existing.kind,
        date: input.date !== undefined ? input.date : existing.date,
        startSlot: input.startSlot !== undefined ? input.startSlot : existing.startSlot,
        endSlot: input.endSlot !== undefined ? input.endSlot : existing.endSlot,
        title: input.title !== undefined ? input.title : (existing.title ?? ''),
        notes: input.notes !== undefined ? input.notes : (existing.notes ?? ''),
        actualMinutes: input.actualMinutes !== undefined ? input.actualMinutes : (existing.actualMinutes ?? 0),
        ...(input.category !== undefined
          ? { category: input.category }
          : existing.category !== undefined
            ? { category: existing.category }
            : {}),
        entries: input.entries !== undefined ? input.entries : (existing.entries ?? []),
        ...(resolvedIsReviewBlock ? { isReviewBlock: true, userAdjusted: resolvedUserAdjusted } : {}),
      }
    : {
        id,
        kind: input.kind !== undefined ? input.kind : 'study',
        date: input.date,
        startSlot: input.startSlot,
        endSlot: input.endSlot,
        title: input.title !== undefined ? input.title : '',
        notes: input.notes !== undefined ? input.notes : '',
        actualMinutes: input.actualMinutes !== undefined ? input.actualMinutes : 0,
        ...(input.category !== undefined ? { category: input.category } : {}),
        entries: input.entries !== undefined ? input.entries : [],
        ...(resolvedIsReviewBlock ? { isReviewBlock: true, userAdjusted: resolvedUserAdjusted } : {}),
      };

  if (candidate.kind !== 'study' && candidate.kind !== 'personal') {
    throw new ApiError(400, 'Campo "kind" inválido. Use "study" ou "personal".');
  }

  if (!isValidCalendarDate(candidate.date)) {
    throw new ApiError(400, 'Campo "date" inválido. Use o formato AAAA-MM-DD com data válida.');
  }

  if (!Number.isInteger(candidate.startSlot) || !Number.isInteger(candidate.endSlot)) {
    throw new ApiError(400, 'Campos "startSlot" e "endSlot" devem ser números inteiros.');
  }
  if (candidate.startSlot < 0 || candidate.startSlot > 95 || candidate.endSlot < 1 || candidate.endSlot > 96) {
    throw new ApiError(400, 'Slots devem estar no intervalo válido de 0 a 96.');
  }
  if (candidate.endSlot <= candidate.startSlot) {
    throw new ApiError(400, 'Campo "endSlot" deve ser maior que "startSlot".');
  }

  if (typeof candidate.title !== 'string' || candidate.title.length > 500) {
    throw new ApiError(400, 'Campo "title" deve ser texto com no máximo 500 caracteres.');
  }
  if (typeof candidate.notes !== 'string' || candidate.notes.length > 2000) {
    throw new ApiError(400, 'Campo "notes" deve ser texto com no máximo 2000 caracteres.');
  }
  if (!Number.isInteger(candidate.actualMinutes) || candidate.actualMinutes < 0 || candidate.actualMinutes > 1440) {
    throw new ApiError(400, 'Campo "actualMinutes" deve ser um inteiro entre 0 e 1440.');
  }
  if (candidate.category !== undefined && (typeof candidate.category !== 'string' || candidate.category.length > 100)) {
    throw new ApiError(400, 'Campo "category" deve ser texto com no máximo 100 caracteres.');
  }

  candidate.entries = validateBlockEntries(candidate.entries);
  if (candidate.kind === 'personal' && candidate.entries.length > 0) {
    throw new ApiError(400, 'Blocos do tipo "personal" não podem conter "entries" de estudo.');
  }
  return candidate;
}

function findOverlappingBlocks(blocks, target) {
  return (Array.isArray(blocks) ? blocks : [])
    .filter(
      (b) =>
        b &&
        b.id !== target.id &&
        b.date === target.date &&
        b.startSlot < target.endSlot &&
        b.endSlot > target.startSlot,
    )
    .map((b) => ({
      id: b.id,
      title: b.title || '',
      startSlot: b.startSlot,
      endSlot: b.endSlot,
      isReviewBlock: Boolean(b.isReviewBlock),
    }));
}

function makeQuestionDuplicateKey(q) {
  const normRef = String(q.questionRef || '').replace(/\/Q0+(\d+)$/, '/Q$1');
  return `${q.date}|${q.disciplineId}|${q.moduleId}|${q.phase}|${normRef}`;
}

function generateUniqueId(prefix, existingIds) {
  for (;;) {
    const candidate = `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
    if (!existingIds.has(candidate)) {
      existingIds.add(candidate);
      return candidate;
    }
  }
}

function validateAndMergeSettings(currentSettings, patch) {
  if (!isPlainObject(patch)) {
    throw new ApiError(400, 'O corpo para /settings deve ser um objeto JSON.');
  }
  const allowedKeys = new Set([
    'startHour',
    'endHour',
    'pomodoroMinutes',
    'strategy',
    'weeklyActivitiesGoal',
    'weeklyQuestionsGoal',
    'disciplineGoals',
    'studentName',
    'reviewSchedule',
    'dismissedReviewWeeks',
  ]);
  const patchKeys = Object.keys(patch).filter((k) => allowedKeys.has(k));
  if (patchKeys.length === 0) {
    throw new ApiError(400, 'Nenhum campo válido de configuração foi informado.');
  }

  const next = structuredClone(currentSettings || {});

  if (patch.startHour !== undefined) {
    if (!Number.isInteger(patch.startHour) || patch.startHour < 0 || patch.startHour > 23) {
      throw new ApiError(400, 'Campo "startHour" deve ser inteiro entre 0 e 23.');
    }
    next.startHour = patch.startHour;
  }
  if (patch.endHour !== undefined) {
    if (!Number.isInteger(patch.endHour) || patch.endHour < 1 || patch.endHour > 24) {
      throw new ApiError(400, 'Campo "endHour" deve ser inteiro entre 1 e 24.');
    }
    next.endHour = patch.endHour;
  }
  if (
    next.startHour !== undefined &&
    next.endHour !== undefined &&
    Number(next.endHour) <= Number(next.startHour)
  ) {
    throw new ApiError(400, 'Campo "endHour" deve ser maior que "startHour".');
  }

  if (patch.pomodoroMinutes !== undefined) {
    if (!Number.isInteger(patch.pomodoroMinutes) || patch.pomodoroMinutes < 1 || patch.pomodoroMinutes > 180) {
      throw new ApiError(400, 'Campo "pomodoroMinutes" deve ser inteiro entre 1 e 180.');
    }
    next.pomodoroMinutes = patch.pomodoroMinutes;
  }

  if (patch.strategy !== undefined) {
    if (patch.strategy !== 'extensivo' && patch.strategy !== 'intensivo') {
      throw new ApiError(400, 'Campo "strategy" deve ser "extensivo" ou "intensivo".');
    }
    next.strategy = patch.strategy;
  }

  if (patch.weeklyActivitiesGoal !== undefined) {
    if (typeof patch.weeklyActivitiesGoal !== 'number' || !Number.isFinite(patch.weeklyActivitiesGoal) || patch.weeklyActivitiesGoal < 0 || patch.weeklyActivitiesGoal > 10000) {
      throw new ApiError(400, 'Campo "weeklyActivitiesGoal" deve ser um número entre 0 e 10000.');
    }
    next.weeklyActivitiesGoal = patch.weeklyActivitiesGoal;
  }

  if (patch.weeklyQuestionsGoal !== undefined) {
    if (typeof patch.weeklyQuestionsGoal !== 'number' || !Number.isFinite(patch.weeklyQuestionsGoal) || patch.weeklyQuestionsGoal < 0 || patch.weeklyQuestionsGoal > 10000) {
      throw new ApiError(400, 'Campo "weeklyQuestionsGoal" deve ser um número entre 0 e 10000.');
    }
    next.weeklyQuestionsGoal = patch.weeklyQuestionsGoal;
  }

  if (patch.studentName !== undefined) {
    if (typeof patch.studentName !== 'string' || patch.studentName.length > 120) {
      throw new ApiError(400, 'Campo "studentName" deve ser texto com no máximo 120 caracteres.');
    }
    next.studentName = patch.studentName;
  }

  if (patch.disciplineGoals !== undefined) {
    if (!isPlainObject(patch.disciplineGoals)) {
      throw new ApiError(400, 'Campo "disciplineGoals" deve ser um objeto.');
    }
    const nextGoals = isPlainObject(next.disciplineGoals) ? { ...next.disciplineGoals } : {};
    for (const [discId, hours] of Object.entries(patch.disciplineGoals)) {
      if (!VALID_DISCIPLINE_IDS.has(discId)) {
        throw new ApiError(400, `Disciplina "${discId}" inválida em "disciplineGoals".`);
      }
      if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 168) {
        throw new ApiError(400, `Meta semanal inválida para "${discId}" (use 0 a 168).`);
      }
      nextGoals[discId] = hours;
    }
    next.disciplineGoals = nextGoals;
  }

  if (patch.reviewSchedule !== undefined) {
    if (!isPlainObject(patch.reviewSchedule)) {
      throw new ApiError(400, 'Campo "reviewSchedule" deve ser um objeto.');
    }
    const rs = patch.reviewSchedule;
    const prevRs = isPlainObject(next.reviewSchedule) ? { ...next.reviewSchedule } : {};
    if (rs.enabled !== undefined) {
      if (typeof rs.enabled !== 'boolean') {
        throw new ApiError(400, 'Campo "reviewSchedule.enabled" deve ser booleano.');
      }
      prevRs.enabled = rs.enabled;
    }
    if (rs.pauseAprendendo !== undefined) {
      if (typeof rs.pauseAprendendo !== 'boolean') {
        throw new ApiError(400, 'Campo "reviewSchedule.pauseAprendendo" deve ser booleano.');
      }
      prevRs.pauseAprendendo = rs.pauseAprendendo;
    }
    if (rs.weekdayIndex !== undefined) {
      if (
        rs.weekdayIndex !== 'auto' &&
        (!Number.isInteger(rs.weekdayIndex) || rs.weekdayIndex < 0 || rs.weekdayIndex > 6)
      ) {
        throw new ApiError(400, 'Campo "reviewSchedule.weekdayIndex" deve ser 0–6 ou "auto".');
      }
      prevRs.weekdayIndex = rs.weekdayIndex;
    }
    if (rs.shift !== undefined) {
      if (rs.shift !== 'morning' && rs.shift !== 'afternoon') {
        throw new ApiError(400, 'Campo "reviewSchedule.shift" deve ser "morning" ou "afternoon".');
      }
      prevRs.shift = rs.shift;
    }
    if (rs.retention !== undefined) {
      if (typeof rs.retention !== 'number' || !Number.isFinite(rs.retention) || rs.retention < 0.8 || rs.retention > 0.97) {
        throw new ApiError(400, 'Campo "reviewSchedule.retention" deve estar entre 0.8 e 0.97.');
      }
      prevRs.retention = rs.retention;
    }
    next.reviewSchedule = prevRs;
  }

  if (patch.dismissedReviewWeeks !== undefined) {
    if (!Array.isArray(patch.dismissedReviewWeeks)) {
      throw new ApiError(400, 'Campo "dismissedReviewWeeks" deve ser um array de datas AAAA-MM-DD.');
    }
    const cleaned = [];
    const seen = new Set();
    for (const item of patch.dismissedReviewWeeks) {
      if (!isValidCalendarDate(item)) {
        throw new ApiError(400, `Data inválida "${String(item)}" em "dismissedReviewWeeks". Use AAAA-MM-DD.`);
      }
      const weekIso = toISODate(getWeekStart(parseLocalDate(item)));
      if (!seen.has(weekIso)) {
        seen.add(weekIso);
        cleaned.push(weekIso);
      }
    }
    cleaned.sort();
    next.dismissedReviewWeeks = cleaned;
  }

  return next;
}

function validateFullPautaBackup(body) {
  if (!isPlainObject(body)) {
    throw new ApiError(400, 'O corpo para PUT /pauta deve ser um objeto JSON de backup v2.');
  }
  if (body.version !== 2) {
    throw new ApiError(400, 'Campo "version" inválido no backup. Esperado: 2.');
  }
  if (!isPlainObject(body.settings)) {
    throw new ApiError(400, 'Campo obrigatório "settings" ausente ou inválido no backup.');
  }
  if (!isPlainObject(body.progress)) {
    throw new ApiError(400, 'Campo obrigatório "progress" ausente ou inválido no backup.');
  }
  if (!Array.isArray(body.blocks)) {
    throw new ApiError(400, 'Campo obrigatório "blocks" ausente ou inválido no backup.');
  }
  if (!isPlainObject(body.history)) {
    throw new ApiError(400, 'Campo obrigatório "history" ausente ou inválido no backup.');
  }

  // Validate settings fields when present
  const settingsKeys = Object.keys(body.settings);
  if (settingsKeys.length > 0) {
    const allowedSettings = new Set([
      'startHour',
      'endHour',
      'pomodoroMinutes',
      'strategy',
      'weeklyActivitiesGoal',
      'weeklyQuestionsGoal',
      'disciplineGoals',
      'studentName',
      'reviewSchedule',
      'dismissedReviewWeeks',
    ]);
    const relevantPatch = {};
    for (const k of settingsKeys) {
      if (allowedSettings.has(k)) relevantPatch[k] = body.settings[k];
    }
    if (Object.keys(relevantPatch).length > 0) {
      validateAndMergeSettings({}, relevantPatch);
    }
  }

  // Validate progress keys & limits
  const progressKeys = Object.keys(body.progress);
  if (progressKeys.length > MAX_BACKUP_PROGRESS_KEYS) {
    throw new ApiError(400, `Campo "progress" excede o limite de ${MAX_BACKUP_PROGRESS_KEYS} registros.`);
  }
  for (const key of progressKeys) {
    const entry = body.progress[key];
    if (!isPlainObject(entry)) {
      throw new ApiError(400, `Entrada inválida em "progress[${key}]".`);
    }
  }

  // Validate blocks & limits
  if (body.blocks.length > MAX_BACKUP_BLOCKS) {
    throw new ApiError(400, `Campo "blocks" excede o limite de ${MAX_BACKUP_BLOCKS} blocos.`);
  }
  for (let i = 0; i < body.blocks.length; i += 1) {
    const blk = body.blocks[i];
    if (!isPlainObject(blk) || typeof blk.id !== 'string' || blk.id.length === 0 || blk.id.length > 128) {
      throw new ApiError(400, `Bloco inválido na posição ${i}: campo "id" obrigatório.`);
    }
    validateAndNormalizeBlock(blk, { id: blk.id });
  }

  // Validate history keys & structure (preserving zero values verbatim — Item 7)
  const historyKeys = Object.keys(body.history);
  if (historyKeys.length > MAX_BACKUP_HISTORY_WEEKS) {
    throw new ApiError(400, `Campo "history" excede o limite de ${MAX_BACKUP_HISTORY_WEEKS} semanas.`);
  }
  for (const weekIso of historyKeys) {
    if (!isValidCalendarDate(weekIso)) {
      throw new ApiError(400, `Chave de semana inválida "${weekIso}" em "history".`);
    }
    const wk = body.history[weekIso];
    if (!isPlainObject(wk)) {
      throw new ApiError(400, `Entrada inválida em "history[${weekIso}]".`);
    }
    for (const phaseKey of ['aprendendo', 'praticando']) {
      if (wk[phaseKey] !== undefined) {
        if (!isPlainObject(wk[phaseKey])) {
          throw new ApiError(400, `Entrada inválida em "history[${weekIso}].${phaseKey}".`);
        }
        for (const [discId, val] of Object.entries(wk[phaseKey])) {
          if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
            throw new ApiError(400, `Valor numérico inválido em "history[${weekIso}].${phaseKey}.${discId}".`);
          }
        }
      }
    }
  }

  // Validate optional questionLogs
  if (body.questionLogs !== undefined) {
    if (!Array.isArray(body.questionLogs)) {
      throw new ApiError(400, 'Campo "questionLogs" deve ser um array.');
    }
    if (body.questionLogs.length > MAX_BACKUP_QUESTIONS) {
      throw new ApiError(400, `Campo "questionLogs" excede o limite de ${MAX_BACKUP_QUESTIONS} questões.`);
    }
    for (let i = 0; i < body.questionLogs.length; i += 1) {
      const q = body.questionLogs[i];
      if (!isPlainObject(q) || typeof q.id !== 'string' || q.id.length === 0 || q.id.length > 128) {
        throw new ApiError(400, `Questão inválida na posição ${i}: campo "id" obrigatório.`);
      }
      validateAndNormalizeQuestion(q, { id: q.id });
    }
  }

  // Validate optional moduleReviews
  if (body.moduleReviews !== undefined) {
    if (!isPlainObject(body.moduleReviews)) {
      throw new ApiError(400, 'Campo "moduleReviews" deve ser um objeto.');
    }
    const revKeys = Object.keys(body.moduleReviews);
    if (revKeys.length > MAX_BACKUP_MODULE_REVIEWS) {
      throw new ApiError(400, `Campo "moduleReviews" excede o limite de ${MAX_BACKUP_MODULE_REVIEWS} registros.`);
    }
    for (const key of revKeys) {
      const card = body.moduleReviews[key];
      if (!isPlainObject(card) || !isValidCalendarDate(card.dueDate)) {
        throw new ApiError(400, `Cartão FSRS inválido em "moduleReviews[${key}]": "dueDate" deve ser AAAA-MM-DD válida.`);
      }
      if (card.stability !== undefined && (typeof card.stability !== 'number' || !Number.isFinite(card.stability) || card.stability <= 0)) {
        throw new ApiError(400, `Campo "stability" inválido em "moduleReviews[${key}]".`);
      }
      if (card.difficulty !== undefined && (typeof card.difficulty !== 'number' || !Number.isFinite(card.difficulty) || card.difficulty < 1 || card.difficulty > 10)) {
        throw new ApiError(400, `Campo "difficulty" inválido em "moduleReviews[${key}]".`);
      }
    }
  }
}

function recordProgressDeltaLocal(state, itemRef, delta) {
  if (!delta) return;
  const weekIso = getCurrentWeekStartIso();
  if (!isPlainObject(state.history)) {
    state.history = {};
  }
  const phase = itemRef.item.phase;
  const discId = itemRef.disc.id;

  if (delta > 0) {
    if (!isPlainObject(state.history[weekIso])) {
      state.history[weekIso] = { aprendendo: {}, praticando: {} };
    }
    if (!isPlainObject(state.history[weekIso][phase])) {
      state.history[weekIso][phase] = {};
    }
    const current = Number(state.history[weekIso][phase][discId] || 0);
    state.history[weekIso][phase][discId] = Math.max(0, current + delta);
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
    if (!isPlainObject(bucket)) continue;
    const current = Math.max(0, Number(bucket[discId] || 0));
    if (current <= 0) continue;
    const take = Math.min(current, remainingToDeduct);
    bucket[discId] = Math.max(0, current - take);
    remainingToDeduct -= take;
  }
}

function isAuthorizedRequest(req, apiToken) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') return false;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) return false;
  return timingSafeEqualStr(match[1], apiToken);
}

function listenOnHost(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    if (host.includes(':')) {
      server.listen({ port, host, ipv6Only: true });
    } else {
      server.listen(port, host);
    }
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try {
      if (!server || !server.listening) {
        server?.close?.(() => {});
        resolve();
        return;
      }
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

export async function startLocalApi({
  port = 8080,
  dataDir,
  store,
  onMutated = () => {},
  hostsOverride = null,
  watchInterfaces = !Array.isArray(hostsOverride),
} = {}) {
  if (!dataDir || !store) {
    throw new Error('dataDir e store são obrigatórios para iniciar a API local.');
  }

  const { token: apiToken, tokenFile } = ensureApiToken(dataDir);
  const { logFile, append: appendAccessLog } = createAccessLogger(dataDir);

  const requestHandler = async (req, res) => {
    const remoteIp = req.socket?.remoteAddress || 'unknown';
    const remotePort = req.socket?.remotePort ?? '-';
    const localIp = req.socket?.localAddress || 'unknown';
    const localPort = req.socket?.localPort ?? port;
    const reqHostHeader = typeof req.headers.host === 'string' ? req.headers.host.slice(0, 120) : '-';
    const reqUaHeader = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 120) : '-';
    let loggedPath = String(req.url || '/').split('?')[0];

    const reply = (statusCode, body) => {
      const json = writeJsonResponse(res, statusCode, body);
      appendAccessLog(
        `HTTP from=${formatHostPort(remoteIp, remotePort)} to=${formatHostPort(localIp, localPort)} method=${req.method || '?'} path=${loggedPath} host=${reqHostHeader} ua=${JSON.stringify(reqUaHeader)} status=${statusCode} response=${summarizeResponse(body, json)}`,
      );
    };

    try {
      let pathname;
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        pathname = decodeURIComponent(reqUrl.pathname);
        loggedPath = pathname;
      } catch {
        reply(400, { ok: false, error: 'URL inválida.' });
        return;
      }

      if (pathname === '/health') {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        reply(200, { ok: true, app: 'cronograma-anpec', version: 2 });
        return;
      }

      if (!isAuthorizedRequest(req, apiToken)) {
        reply(401, { ok: false, error: 'Não autorizado.' });
        return;
      }

      if (pathname === '/pauta') {
        if (req.method === 'GET') {
          reply(200, store.readState());
          return;
        }
        if (req.method === 'PUT') {
          const body = await readJsonBody(req);
          validateFullPautaBackup(body);
          const { result: summary } = await store.mutateState(() => ({
            nextState: structuredClone(body),
            result: {
              ok: true,
              backupCreated: true,
              summary: {
                blocks: body.blocks.length,
                questionLogs: Array.isArray(body.questionLogs) ? body.questionLogs.length : 0,
                progressKeys: Object.keys(body.progress).length,
                moduleReviews: isPlainObject(body.moduleReviews) ? Object.keys(body.moduleReviews).length : 0,
                historyWeeks: Object.keys(body.history).length,
              },
            },
          }));
          onMutated();
          reply(200, summary);
          return;
        }
        reply(405, { ok: false, error: 'Método não permitido.' });
        return;
      }

      if (pathname === '/catalog') {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const disciplines = ANPEC_DISCIPLINES.map((disc) => ({
          id: disc.id,
          shortName: disc.shortName,
          name: disc.name,
          defaultWeeklyGoalHours: disc.defaultWeeklyGoalHours,
          modules: disc.modules.map((mod) => ({
            id: mod.id,
            number: mod.number,
            name: mod.name,
            hasAprendendo: moduleHasReviewStage(mod, REVIEW_STAGES.APRENDENDO),
            hasLista1: moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L1),
            hasLista2: moduleHasReviewStage(mod, REVIEW_STAGES.PRATICANDO_L2),
            topics: mod.topics.map((t) => ({
              id: t.id,
              title: t.title,
              phase: t.phase,
              totalCount: t.totalCount,
              defaultIncluded: t.defaultIncluded,
              priorities: t.priorities,
            })),
            lists: mod.lists.map((l) => ({
              id: l.id,
              title: l.title,
              phase: l.phase,
              listType: l.listType,
              totalCount: l.totalCount,
              defaultIncluded: l.defaultIncluded,
              priorities: l.priorities,
            })),
          })),
        }));
        reply(200, { disciplines });
        return;
      }

      const moduleStagesMatch = /^\/modules\/([^/]+)\/stages$/.exec(pathname);
      if (moduleStagesMatch) {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const moduleId = moduleStagesMatch[1];
        const modRef = getModuleRefById(moduleId);
        if (!modRef) {
          throw new ApiError(400, `Módulo "${moduleId}" não existe no currículo ANPEC.`);
        }
        const state = store.readState();
        const strategy = state?.settings?.strategy || 'extensivo';
        const stages = REVIEW_STAGE_LIST.map((stg) => {
          const hasStage = moduleHasReviewStage(modRef.mod, stg);
          const stats = hasStage ? getModuleStageStats(state, modRef.mod, stg, strategy) : null;
          const srs = hasStage ? getModuleReviewCard(state, moduleId, stg) : null;
          return {
            stage: stg,
            label: REVIEW_STAGE_META[stg].label,
            hasStage,
            total: stats ? stats.total : 0,
            done: stats ? stats.done : 0,
            pct: stats ? stats.pct : 0,
            isComplete: stats ? stats.isComplete : false,
            priority: stats ? stats.priority : 0,
            srs,
          };
        });
        reply(200, {
          moduleId,
          moduleName: modRef.mod.name,
          disciplineId: modRef.disc.id,
          disciplineName: modRef.disc.name,
          stages,
        });
        return;
      }

      if (pathname === '/analytics') {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const parsedUrl = new URL(req.url || '/analytics', 'http://127.0.0.1');
        const { weekStartDate, weekStartIso } = resolveWeekStartParam(
          parsedUrl.searchParams.get('weekStartIso'),
          'weekStartIso',
        );
        const scope = parsedUrl.searchParams.get('scope') || 'week';
        if (scope !== 'week' && scope !== 'all') {
          throw new ApiError(400, 'Parâmetro "scope" inválido. Use "week" ou "all".');
        }
        const source = parsedUrl.searchParams.get('source') || 'planned';
        if (source !== 'planned' && source !== 'actual') {
          throw new ApiError(400, 'Parâmetro "source" inválido. Use "planned" ou "actual".');
        }
        const phase = parsedUrl.searchParams.get('phase') || 'all';
        if (phase !== 'all' && phase !== 'aprendendo' && phase !== 'praticando') {
          throw new ApiError(400, 'Parâmetro "phase" inválido. Use "all", "aprendendo" ou "praticando".');
        }

        const state = store.readState();
        const rawMetrics = computeAnpecMetrics(state);
        const byDisciplineObj = {};
        for (const [discId, row] of rawMetrics.byDiscipline.entries()) {
          byDisciplineObj[discId] = {
            disciplineId: row.disc.id,
            disciplineName: row.disc.name,
            aprendendo: row.aprendendo,
            praticando: row.praticando,
          };
        }
        const metrics = {
          strategy: rawMetrics.strategy,
          recentPace: rawMetrics.recentPace,
          aprendendo: rawMetrics.aprendendo,
          praticando: rawMetrics.praticando,
          byDiscipline: byDisciplineObj,
          reviewItemsCount: rawMetrics.reviewItems.length,
        };

        const evolution = computeEvolutionSeries(state);
        const rawSlices = computeStudyTimeSlices(state, weekStartDate, { scope, source });
        const timeSlices = {
          totalMinutes: rawSlices.totalMinutes,
          reviewMinutes: Math.round(rawSlices.reviewMinutes || 0),
          unassignedMinutes: Math.round(rawSlices.unassignedMinutes || 0),
          slices: rawSlices.slices.map((s) => ({
            disciplineId: s.disc.id,
            disciplineName: s.disc.name,
            minutes: Math.round(s.minutes),
            pct: s.pct,
          })),
        };

        const rawWeek = computeWeekSummary(state, weekStartDate);
        const weekDiscMinsObj = {};
        for (const [discId, mins] of rawWeek.weekDiscMins.entries()) {
          const discDef = getDisciplineById(discId);
          const goalHours = Number(state.settings?.disciplineGoals?.[discId] ?? discDef?.defaultWeeklyGoalHours ?? 6);
          const goalMins = goalHours * 60;
          weekDiscMinsObj[discId] = {
            planned: Math.round(mins.planned),
            actual: Math.round(mins.actual),
            goalHours,
            plannedGoalPct: goalMins > 0 ? Math.round((mins.planned / goalMins) * 100) : 0,
            actualGoalPct: goalMins > 0 ? Math.round((mins.actual / goalMins) * 100) : 0,
          };
        }
        const weekSummary = {
          plannedStudyMins: Math.round(rawWeek.plannedStudyMins),
          actualStudyMins: Math.round(rawWeek.actualStudyMins),
          plannedPersonalMins: Math.round(rawWeek.plannedPersonalMins),
          reviewPlannedMins: Math.round(rawWeek.reviewPlannedMins || 0),
          reviewActualMins: Math.round(rawWeek.reviewActualMins || 0),
          byDiscipline: weekDiscMinsObj,
        };

        const fsrsQueue = computeFsrsQueue(state, { stage: 'all', disciplineId: 'all' });
        const orphanFlagged = getOrphanReviewQuestions(state, { disciplineId: 'all', stage: 'all' });
        const flaggedQuestionsCount = (Array.isArray(state.questionLogs) ? state.questionLogs : []).filter(
          (q) => q && q.includeInReview,
        ).length;
        const fsrsSummary = {
          overdueCount: fsrsQueue.overdue.length,
          todayCount: fsrsQueue.today.length,
          dueCount: fsrsQueue.dueCount,
          upcoming7Count: fsrsQueue.upcoming7.length,
          totalScheduled: fsrsQueue.totalScheduled,
          avgRetentionPct: fsrsQueue.avgRetentionPct,
          pauseAprendendo: fsrsQueue.pauseAprendendo,
          pausedAprendendoCount: fsrsQueue.pausedAprendendoCount,
          flaggedQuestionsCount,
          orphanFlaggedGroupsCount: orphanFlagged.length,
        };

        const rawDiff = computeQuestionDifficultyMetrics(state, { phase });
        const questionDifficulty = {
          total: rawDiff.total,
          facil: rawDiff.facil,
          media: rawDiff.media,
          dificil: rawDiff.dificil,
          facilPct: rawDiff.facilPct,
          mediaPct: rawDiff.mediaPct,
          dificilPct: rawDiff.dificilPct,
          totalSeconds: rawDiff.totalSeconds,
          byDiscipline: rawDiff.byDiscipline.map((d) => ({
            disciplineId: d.disc.id,
            disciplineName: d.disc.name,
            total: d.total,
            facil: d.facil,
            media: d.media,
            dificil: d.dificil,
            facilPct: d.facilPct,
            mediaPct: d.mediaPct,
            dificilPct: d.dificilPct,
            difficultyIndex: Number(d.difficultyIndex.toFixed(2)),
          })),
          hardestModules: rawDiff.hardestModules.map((m) => ({
            disciplineId: m.disc.id,
            disciplineName: m.disc.name,
            moduleId: m.mod.id,
            moduleName: m.mod.name,
            total: m.total,
            facil: m.facil,
            media: m.media,
            dificil: m.dificil,
            facilPct: m.facilPct,
            mediaPct: m.mediaPct,
            dificilPct: m.dificilPct,
            difficultyScore: Number(m.difficultyScore.toFixed(2)),
            hardRefs: m.hardRefs,
          })),
        };

        reply(200, {
          weekStartIso,
          scope,
          source,
          phase,
          metrics,
          evolution,
          timeSlices,
          weekSummary,
          questionDifficulty,
          fsrsSummary,
        });
        return;
      }

      if (pathname === '/questions') {
        if (req.method === 'GET') {
          const state = store.readState();
          reply(200, Array.isArray(state.questionLogs) ? state.questionLogs : []);
          return;
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          const isArrayInput = Array.isArray(body);
          const rawItems = isArrayInput ? body : [body];
          if (rawItems.length === 0) {
            throw new ApiError(400, 'Envie ao menos uma questão para cadastrar.');
          }
          const { result: created } = await store.mutateState((draft) => {
            if (!Array.isArray(draft.questionLogs)) draft.questionLogs = [];
            const existingIds = new Set(draft.questionLogs.map((q) => q.id));
            const existingDupKeys = new Set(draft.questionLogs.map((q) => makeQuestionDuplicateKey(q)));
            const createdRecords = rawItems.map((item) => {
              const id = generateUniqueId('qlog', existingIds);
              const normalized = validateAndNormalizeQuestion(item, { id });
              const dupKey = makeQuestionDuplicateKey(normalized);
              if (existingDupKeys.has(dupKey)) {
                throw new ApiError(
                  409,
                  `Questão duplicada: "${normalized.questionRef}" já registrada em ${normalized.date} para ${normalized.disciplineId}/${normalized.moduleId} (${normalized.phase}).`,
                );
              }
              existingDupKeys.add(dupKey);
              return normalized;
            });
            draft.questionLogs.push(...createdRecords);
            return { result: isArrayInput ? createdRecords : createdRecords[0] };
          });
          onMutated();
          reply(201, created);
          return;
        }
        reply(405, { ok: false, error: 'Método não permitido.' });
        return;
      }

      const questionMatch = /^\/questions\/([^/]+)$/.exec(pathname);
      if (questionMatch) {
        const targetId = questionMatch[1];
        if (req.method === 'PATCH') {
          const body = await readJsonBody(req);
          if (!isPlainObject(body)) {
            throw new ApiError(400, 'Corpo de atualização deve ser um objeto JSON.');
          }
          const allowed = [
            'date',
            'disciplineId',
            'moduleId',
            'phase',
            'stage',
            'questionRef',
            'difficulty',
            'elapsedSeconds',
            'note',
            'includeInReview',
          ];
          if (!allowed.some((k) => body[k] !== undefined)) {
            throw new ApiError(400, 'Nenhum campo válido informado para atualização.');
          }
          const { result: updated } = await store.mutateState((draft) => {
            const list = Array.isArray(draft.questionLogs) ? draft.questionLogs : [];
            const idx = list.findIndex((q) => q.id === targetId);
            if (idx === -1) {
              throw new ApiError(404, `Questão "${targetId}" não encontrada.`);
            }
            const nextItem = validateAndNormalizeQuestion(body, { existing: list[idx] });
            list[idx] = nextItem;
            draft.questionLogs = list;
            return { result: nextItem };
          });
          onMutated();
          reply(200, updated);
          return;
        }
        if (req.method === 'DELETE') {
          const { result: deleted } = await store.mutateState((draft) => {
            const list = Array.isArray(draft.questionLogs) ? draft.questionLogs : [];
            const idx = list.findIndex((q) => q.id === targetId);
            if (idx === -1) {
              throw new ApiError(404, `Questão "${targetId}" não encontrada.`);
            }
            const [removed] = list.splice(idx, 1);
            draft.questionLogs = list;
            return { result: removed };
          });
          onMutated();
          reply(200, { ok: true, deleted });
          return;
        }
        reply(405, { ok: false, error: 'Método não permitido.' });
        return;
      }

      if (pathname === '/blocks') {
        if (req.method === 'GET') {
          const state = store.readState();
          reply(200, Array.isArray(state.blocks) ? state.blocks : []);
          return;
        }
        if (req.method === 'POST') {
          const body = await readJsonBody(req);
          const { result: created } = await store.mutateState((draft) => {
            if (!Array.isArray(draft.blocks)) draft.blocks = [];
            const existingIds = new Set(draft.blocks.map((b) => b.id));
            const id = generateUniqueId('blk', existingIds);
            const block = validateAndNormalizeBlock(body, { id });
            const overlaps = findOverlappingBlocks(draft.blocks, block);
            draft.blocks.push(block);
            return { result: overlaps.length > 0 ? { ...block, overlaps } : block };
          });
          onMutated();
          reply(201, created);
          return;
        }
        reply(405, { ok: false, error: 'Método não permitido.' });
        return;
      }

      if (pathname === '/blocks/copy-prev-week') {
        if (req.method !== 'POST') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req, { allowEmpty: true });
        if (!isPlainObject(body)) {
          throw new ApiError(400, 'O corpo para /blocks/copy-prev-week deve ser um objeto JSON.');
        }
        if (body.overwrite !== undefined && typeof body.overwrite !== 'boolean') {
          throw new ApiError(400, 'Campo "overwrite" deve ser booleano (true ou false).');
        }
        const overwrite = Boolean(body.overwrite);
        const { weekStartDate, weekStartIso } = resolveWeekStartParam(body.weekStartIso, 'weekStartIso');
        const prevWeekStart = addDays(weekStartDate, -7);
        const prevWeekStartIso = toISODate(prevWeekStart);
        const targetDates = new Set(getWeekDays(weekStartDate).map((d) => d.iso));
        const prevDates = new Set(getWeekDays(prevWeekStart).map((d) => d.iso));

        const { result: copiedRes } = await store.mutateState((draft) => {
          if (!Array.isArray(draft.blocks)) draft.blocks = [];
          const existingTargetNonReview = draft.blocks.filter(
            (b) => targetDates.has(b.date) && !b.isReviewBlock,
          );
          if (existingTargetNonReview.length > 0 && !overwrite) {
            throw new ApiError(
              409,
              `A semana ${weekStartIso} já possui ${existingTargetNonReview.length} bloco(s). Envie "overwrite": true para substituir.`,
            );
          }

          const sourceBlocks = draft.blocks.filter((b) => prevDates.has(b.date) && !b.isReviewBlock);
          if (overwrite) {
            draft.blocks = draft.blocks.filter((b) => !(targetDates.has(b.date) && !b.isReviewBlock));
          }
          const existingIds = new Set(draft.blocks.map((b) => b.id));
          const created = sourceBlocks.map((b) => {
            const shiftedDate = toISODate(addDays(parseLocalDate(b.date), 7));
            const clone = structuredClone(b);
            clone.id = generateUniqueId('blk', existingIds);
            clone.date = shiftedDate;
            clone.actualMinutes = 0;
            return clone;
          });
          draft.blocks.push(...created);
          return {
            result: {
              ok: true,
              weekStartIso,
              prevWeekStartIso,
              copied: created.length,
              blocks: created,
            },
          };
        });
        onMutated();
        reply(201, copiedRes);
        return;
      }

      const logMinutesMatch = /^\/blocks\/([^/]+)\/log-minutes$/.exec(pathname);
      if (logMinutesMatch) {
        if (req.method !== 'POST') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const targetId = logMinutesMatch[1];
        const body = await readJsonBody(req);
        if (!isPlainObject(body)) {
          throw new ApiError(400, 'O corpo para /blocks/:id/log-minutes deve ser um objeto JSON.');
        }
        const mins = body.minutes;
        if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
          throw new ApiError(400, 'Campo "minutes" deve ser um inteiro entre 1 e 1440.');
        }
        const { result: logged } = await store.mutateState((draft) => {
          const list = Array.isArray(draft.blocks) ? draft.blocks : [];
          const idx = list.findIndex((b) => b.id === targetId);
          if (idx === -1) {
            throw new ApiError(404, `Bloco "${targetId}" não encontrado.`);
          }
          const prev = Math.max(0, Number(list[idx].actualMinutes || 0));
          const nextTotal = prev + mins;
          if (nextTotal > 1440) {
            throw new ApiError(400, `Total de minutos (${nextTotal}) excede o limite de 1440 minutos por bloco.`);
          }
          list[idx].actualMinutes = nextTotal;
          return {
            result: {
              ok: true,
              id: targetId,
              addedMinutes: mins,
              actualMinutes: nextTotal,
              block: list[idx],
            },
          };
        });
        onMutated();
        reply(200, logged);
        return;
      }

      const blockMatch = /^\/blocks\/([^/]+)$/.exec(pathname);
      if (blockMatch) {
        const targetId = blockMatch[1];
        if (req.method === 'PATCH') {
          const body = await readJsonBody(req);
          if (!isPlainObject(body)) {
            throw new ApiError(400, 'Corpo de atualização deve ser um objeto JSON.');
          }
          const allowed = [
            'kind',
            'date',
            'startSlot',
            'endSlot',
            'title',
            'notes',
            'actualMinutes',
            'category',
            'entries',
            'isReviewBlock',
            'userAdjusted',
          ];
          if (!allowed.some((k) => body[k] !== undefined)) {
            throw new ApiError(400, 'Nenhum campo válido informado para atualização.');
          }
          const { result: updated } = await store.mutateState((draft) => {
            const list = Array.isArray(draft.blocks) ? draft.blocks : [];
            const idx = list.findIndex((b) => b.id === targetId);
            if (idx === -1) {
              throw new ApiError(404, `Bloco "${targetId}" não encontrado.`);
            }
            const nextBlock = validateAndNormalizeBlock(body, { existing: list[idx] });
            const overlaps = findOverlappingBlocks(list, nextBlock);
            list[idx] = nextBlock;
            draft.blocks = list;
            return { result: overlaps.length > 0 ? { ...nextBlock, overlaps } : nextBlock };
          });
          onMutated();
          reply(200, updated);
          return;
        }
        if (req.method === 'DELETE') {
          const { result: deleted } = await store.mutateState((draft) => {
            const list = Array.isArray(draft.blocks) ? draft.blocks : [];
            const idx = list.findIndex((b) => b.id === targetId);
            if (idx === -1) {
              throw new ApiError(404, `Bloco "${targetId}" não encontrado.`);
            }
            const [removed] = list.splice(idx, 1);
            draft.blocks = list;
            if (removed?.isReviewBlock && removed.date) {
              const weekIso = toISODate(getWeekStart(parseLocalDate(removed.date)));
              if (!isPlainObject(draft.settings)) draft.settings = {};
              if (!Array.isArray(draft.settings.dismissedReviewWeeks)) {
                draft.settings.dismissedReviewWeeks = [];
              }
              if (!draft.settings.dismissedReviewWeeks.includes(weekIso)) {
                draft.settings.dismissedReviewWeeks.push(weekIso);
              }
            }
            return { result: removed };
          });
          onMutated();
          reply(200, { ok: true, deleted });
          return;
        }
        reply(405, { ok: false, error: 'Método não permitido.' });
        return;
      }

      if (pathname === '/progress/reset') {
        if (req.method !== 'POST') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req);
        if (!isPlainObject(body) || body.confirm !== true) {
          throw new ApiError(400, 'Operação destrutiva: envie {"confirm": true} para zerar progresso e histórico.');
        }
        if (body.resetReviews !== undefined && typeof body.resetReviews !== 'boolean') {
          throw new ApiError(400, 'Campo "resetReviews" deve ser booleano (true ou false).');
        }
        if (body.resetQuestions !== undefined && typeof body.resetQuestions !== 'boolean') {
          throw new ApiError(400, 'Campo "resetQuestions" deve ser booleano (true ou false).');
        }
        const resetReviews = Boolean(body.resetReviews);
        const resetQuestions = Boolean(body.resetQuestions);
        const { result: resetRes } = await store.mutateState((draft) => {
          const clearedProgressKeys = isPlainObject(draft.progress) ? Object.keys(draft.progress).length : 0;
          const clearedHistoryWeeks = isPlainObject(draft.history) ? Object.keys(draft.history).length : 0;
          const clearedReviewCards = resetReviews && isPlainObject(draft.moduleReviews)
            ? Object.keys(draft.moduleReviews).length
            : 0;
          const clearedQuestions = resetQuestions && Array.isArray(draft.questionLogs)
            ? draft.questionLogs.length
            : 0;
          draft.progress = {};
          draft.history = {};
          if (resetReviews) {
            draft.moduleReviews = {};
          }
          if (resetQuestions) {
            draft.questionLogs = [];
          }
          return {
            result: {
              ok: true,
              clearedProgressKeys,
              clearedHistoryWeeks,
              ...(resetReviews ? { clearedReviewCards } : {}),
              ...(resetQuestions ? { clearedQuestions } : {}),
            },
          };
        });
        onMutated();
        reply(200, resetRes);
        return;
      }

      if (pathname.startsWith('/progress/')) {
        const key = pathname.slice('/progress/'.length);
        const itemRef = getItemRef(key);
        if (!key || !itemRef) {
          throw new ApiError(400, `Chave de progresso "${key}" não existe no currículo ANPEC.`);
        }
        if (req.method === 'DELETE') {
          const { result: removed } = await store.mutateState((draft) => {
            if (!isPlainObject(draft.progress) || !Object.prototype.hasOwnProperty.call(draft.progress, key)) {
              throw new ApiError(404, `Progresso "${key}" não possui registro personalizado.`);
            }
            const existing = isPlainObject(draft.progress[key]) ? draft.progress[key] : {};
            const prevDone = Math.max(0, Math.min(itemRef.item.totalCount, Number(existing.doneCount || 0)));
            const prevIncluded =
              existing.included !== undefined ? Boolean(existing.included) : Boolean(itemRef.item.defaultIncluded);
            if (prevIncluded && prevDone > 0) {
              recordProgressDeltaLocal(draft, itemRef, -prevDone);
            }
            delete draft.progress[key];
            const itemStage = getItemReviewStage(itemRef.item);
            if (itemStage) {
              cleanupOrphanAutoFsrsOnProgressDrop(draft, itemRef.mod.id, itemStage);
            }
            return { result: { ok: true, key } };
          });
          onMutated();
          reply(200, removed);
          return;
        }
        if (req.method !== 'PATCH') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req);
        if (!isPlainObject(body)) {
          throw new ApiError(400, 'O corpo para /progress deve ser um objeto JSON.');
        }
        const allowed = ['doneCount', 'needsReview', 'included', 'note'];
        if (!allowed.some((k) => body[k] !== undefined)) {
          throw new ApiError(400, 'Informe ao menos um campo válido: doneCount, needsReview, included ou note.');
        }
        if (
          body.doneCount !== undefined &&
          (!Number.isInteger(body.doneCount) || body.doneCount < 0 || body.doneCount > itemRef.item.totalCount)
        ) {
          throw new ApiError(
            400,
            `Campo "doneCount" deve ser inteiro entre 0 e ${itemRef.item.totalCount} para "${key}".`,
          );
        }
        if (body.needsReview !== undefined && typeof body.needsReview !== 'boolean') {
          throw new ApiError(400, 'Campo "needsReview" deve ser booleano (true ou false).');
        }
        if (body.included !== undefined && typeof body.included !== 'boolean') {
          throw new ApiError(400, 'Campo "included" deve ser booleano (true ou false).');
        }
        if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 500)) {
          throw new ApiError(400, 'Campo "note" deve ser texto com no máximo 500 caracteres.');
        }

        const { result: updatedProgress } = await store.mutateState((draft) => {
          if (!isPlainObject(draft.progress)) draft.progress = {};
          const existing = isPlainObject(draft.progress[key]) ? draft.progress[key] : {};
          const prevDone = Math.max(0, Math.min(itemRef.item.totalCount, Number(existing.doneCount || 0)));
          const prevIncluded = existing.included !== undefined ? Boolean(existing.included) : Boolean(itemRef.item.defaultIncluded);
          const next = { ...existing };
          if (body.doneCount !== undefined) next.doneCount = body.doneCount;
          if (body.needsReview !== undefined) next.needsReview = body.needsReview;
          if (body.included !== undefined) next.included = body.included;
          if (body.note !== undefined) next.note = body.note;
          draft.progress[key] = next;

          const nextDone = Math.max(0, Math.min(itemRef.item.totalCount, Number(next.doneCount || 0)));
          const nextIncluded = next.included !== undefined ? Boolean(next.included) : Boolean(itemRef.item.defaultIncluded);
          const effectivePrev = prevIncluded ? prevDone : 0;
          const effectiveNext = nextIncluded ? nextDone : 0;
          const delta = effectiveNext - effectivePrev;
          if (delta !== 0) {
            recordProgressDeltaLocal(draft, itemRef, delta);
          }

          const itemStage = getItemReviewStage(itemRef.item);
          const strategy = draft.settings?.strategy || 'extensivo';
          const stageStats = itemStage
            ? getModuleStageStats(draft, itemRef.mod, itemStage, strategy)
            : null;
          let reviewScheduled = null;
          if (itemStage && stageStats?.isComplete) {
            const init = ensureModuleStageFsrsOnProgress(draft, itemRef.mod.id, itemStage, {
              todayIso: getLocalTodayIso(),
            });
            if (init?.srs?.dueDate) {
              reviewScheduled = {
                moduleId: itemRef.mod.id,
                stage: init.stage,
                created: Boolean(init.created),
                dueDate: init.srs.dueDate,
              };
            }
          } else if (itemStage && stageStats && !stageStats.isComplete) {
            cleanupOrphanAutoFsrsOnProgressDrop(draft, itemRef.mod.id, itemStage);
          }

          return {
            result: {
              key,
              progress: next,
              ...(stageStats
                ? {
                    stageProgress: {
                      moduleId: itemRef.mod.id,
                      stage: itemStage,
                      done: stageStats.done,
                      total: stageStats.total,
                      pct: stageStats.pct,
                      isComplete: stageStats.isComplete,
                    },
                  }
                : {}),
              reviewScheduled,
            },
          };
        });
        onMutated();
        reply(200, updatedProgress);
        return;
      }

      if (pathname === '/reviews/sync') {
        if (req.method !== 'POST') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req, { allowEmpty: true });
        if (!isPlainObject(body)) {
          throw new ApiError(400, 'O corpo para /reviews/sync deve ser um objeto JSON.');
        }
        if (body.forceRecreate !== undefined && typeof body.forceRecreate !== 'boolean') {
          throw new ApiError(400, 'Campo "forceRecreate" deve ser booleano (true ou false).');
        }
        const { weekStartDate, weekStartIso } = resolveWeekStartParam(body.weekStartIso, 'weekStartIso');
        const forceRecreate = Boolean(body.forceRecreate);
        const { result: syncOutcome } = await store.mutateState((draft) => {
          const outcome = syncWeeklyReviewBlock(draft, weekStartDate, {
            forceRecreate,
            todayIso: getLocalTodayIso(),
          });
          return {
            result: {
              ok: true,
              weekStartIso,
              ...outcome,
            },
          };
        });
        if (syncOutcome.changed) {
          onMutated();
        }
        reply(200, syncOutcome);
        return;
      }

      if (pathname === '/reviews/conflicts') {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const parsedUrl = new URL(req.url || '/reviews/conflicts', 'http://127.0.0.1');
        const { weekStartDate, weekStartIso } = resolveWeekStartParam(
          parsedUrl.searchParams.get('weekStartIso'),
          'weekStartIso',
        );
        const state = store.readState();
        const conflicts = getWeekReviewConflicts(state, weekStartDate);
        reply(200, { weekStartIso, conflicts });
        return;
      }

      if (pathname === '/reviews') {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const parsedUrl = new URL(req.url || '/reviews', 'http://127.0.0.1');
        const rawDiscParam = parsedUrl.searchParams.get('disciplineId');
        let disciplineId = 'all';
        if (rawDiscParam !== null && rawDiscParam !== '') {
          if (rawDiscParam === 'all') {
            disciplineId = 'all';
          } else if (VALID_DISCIPLINE_IDS.has(rawDiscParam)) {
            disciplineId = rawDiscParam;
          } else {
            throw new ApiError(400, 'Parâmetro "disciplineId" inválido. Use: all, mat, est, micro ou macro.');
          }
        }
        const rawStageParam = parsedUrl.searchParams.get('stage');
        let stage = 'all';
        if (rawStageParam !== null && rawStageParam !== '') {
          if (rawStageParam === 'all') {
            stage = 'all';
          } else {
            const norm = normalizeReviewStage(rawStageParam);
            if (!norm) {
              throw new ApiError(
                400,
                'Parâmetro "stage" inválido. Use: all, aprendendo, praticando_l1 (l1) ou praticando_l2 (l2).',
              );
            }
            stage = norm;
          }
        }
        const state = store.readState();
        const queue = computeFsrsQueue(state, { stage, disciplineId });
        const serializeModule = (e) => ({
          reviewKey: e.reviewKey,
          moduleId: e.moduleId,
          moduleName: e.mod.name,
          stage: e.stage,
          stageLabel: e.stageMeta.label,
          disciplineId: e.disc.id,
          disciplineName: e.disc.name,
          completionPct: e.completion.pct,
          priority: e.priority,
          dueDate: e.dueDate,
          daysUntilDue: e.daysUntilDue,
          retrievabilityPct: e.retrievabilityPct,
          srs: e.srs,
          previews: e.previews,
        });
        const serializeUnscheduled = (e) => ({
          reviewKey: e.reviewKey,
          moduleId: e.moduleId,
          moduleName: e.mod.name,
          stage: e.stage,
          stageLabel: e.stageMeta.label,
          disciplineId: e.disc.id,
          disciplineName: e.disc.name,
          completionPct: e.completion.pct,
          priority: e.priority,
          prereqReady: e.prereqReady,
          hardCount: e.hardCount,
          mediumCount: e.mediumCount,
          previews: e.previews,
        });
        const byDateObj = {};
        for (const [iso, list] of queue.byDate.entries()) {
          byDateObj[iso] = list.map((e) => ({
            reviewKey: e.reviewKey,
            moduleId: e.moduleId,
            moduleName: e.mod.name,
            stage: e.stage,
            disciplineId: e.disc.id,
          }));
        }
        reply(200, {
          todayIso: queue.todayIso,
          retention: queue.retention,
          pauseAprendendo: queue.pauseAprendendo,
          pausedAprendendoCount: queue.pausedAprendendoCount,
          disciplineId,
          stage: queue.activeStage,
          unscheduledTargetStage: queue.unscheduledTargetStage,
          totalInScope: queue.totalInScope,
          dueCount: queue.dueCount,
          totalScheduled: queue.totalScheduled,
          scheduledByStage: queue.scheduledByStage,
          dueByStage: queue.dueByStage,
          avgRetentionPct: queue.avgRetentionPct,
          overdue: queue.overdue.map(serializeModule),
          today: queue.today.map(serializeModule),
          upcoming7: queue.upcoming7.map(serializeModule),
          later: queue.later.map(serializeModule),
          unscheduled: queue.unscheduled.map(serializeUnscheduled),
          byDate: byDateObj,
        });
        return;
      }

      const reviewPreviewMatch = /^\/reviews\/([^/]+)\/preview$/.exec(pathname);
      if (reviewPreviewMatch) {
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const rawTarget = reviewPreviewMatch[1];
        const [rawModuleId, pathStageRaw] = rawTarget.split(':');
        const modRef = getModuleRefById(rawModuleId);
        if (!rawModuleId || !modRef) {
          throw new ApiError(400, `Módulo "${rawModuleId}" não existe no currículo ANPEC.`);
        }
        const parsedUrl = new URL(req.url || pathname, 'http://127.0.0.1');
        const queryStageRaw = parsedUrl.searchParams.get('stage');
        const stageInput = pathStageRaw || queryStageRaw || REVIEW_STAGES.APRENDENDO;
        const stage = normalizeReviewStage(stageInput);
        if (!stage) {
          throw new ApiError(400, 'Campo "stage" inválido. Use "aprendendo", "praticando_l1" (l1) ou "praticando_l2" (l2).');
        }
        if (!moduleHasReviewStage(modRef.mod, stage)) {
          throw new ApiError(400, `O módulo "${rawModuleId}" não possui a etapa "${stage}".`);
        }
        const state = store.readState();
        const { retention } = getReviewScheduleSettings(state);
        const existingSrs = getModuleReviewCard(state, rawModuleId, stage);
        const previews = previewFsrsRatings(existingSrs, {
          todayIso: getLocalTodayIso(),
          retention,
        });
        reply(200, {
          moduleId: rawModuleId,
          moduleName: modRef.mod.name,
          disciplineId: modRef.disc.id,
          stage,
          retention,
          srs: existingSrs,
          previews,
        });
        return;
      }

      if (pathname.startsWith('/reviews/')) {
        const rawTarget = pathname.slice('/reviews/'.length);
        const [rawModuleId, pathStageRaw] = rawTarget.split(':');
        const modRef = getModuleRefById(rawModuleId);
        if (!rawModuleId || !modRef) {
          throw new ApiError(400, `Módulo "${rawModuleId}" não existe no currículo ANPEC.`);
        }
        const parsedUrl = new URL(req.url || pathname, 'http://127.0.0.1');
        const queryStageRaw = parsedUrl.searchParams.get('stage');

        if (req.method === 'DELETE') {
          const stageInput = pathStageRaw || queryStageRaw || REVIEW_STAGES.APRENDENDO;
          const stage = normalizeReviewStage(stageInput);
          if (!stage) {
            throw new ApiError(400, 'Campo "stage" inválido. Use "aprendendo", "praticando_l1" (l1) ou "praticando_l2" (l2).');
          }
          const { result: deleted } = await store.mutateState((draft) => {
            const ok = removeModuleFromFsrs(draft, rawModuleId, stage);
            if (!ok) {
              throw new ApiError(404, `Revisão "${rawModuleId}:${stage}" não está agendada.`);
            }
            return { result: { ok: true, moduleId: rawModuleId, stage } };
          });
          onMutated();
          reply(200, deleted);
          return;
        }
        if (req.method !== 'POST') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req);
        if (!isPlainObject(body)) {
          throw new ApiError(400, 'O corpo para /reviews/:moduleId deve ser um objeto JSON.');
        }
        const stageInput = body.stage || pathStageRaw || queryStageRaw || REVIEW_STAGES.APRENDENDO;
        const stage = normalizeReviewStage(stageInput);
        if (!stage) {
          throw new ApiError(400, 'Campo "stage" inválido. Use "aprendendo", "praticando_l1" (l1) ou "praticando_l2" (l2).');
        }
        if (!moduleHasReviewStage(modRef.mod, stage)) {
          throw new ApiError(400, `O módulo "${rawModuleId}" não possui a etapa "${stage}".`);
        }
        const rawRating = body.rating !== undefined ? body.rating : body.difficulty;
        const rating = normalizeFsrsRating(rawRating);
        if (!rating) {
          throw new ApiError(
            400,
            'Campo "rating" (ou "difficulty") inválido. Use 1 (muito_dificil), 2 (dificil), 3 (medio) ou 4 (facil).',
          );
        }
        const { result: reviewed } = await store.mutateState((draft) => {
          const updated = reviewModuleWithFsrs(draft, rawModuleId, rating, {
            stage,
            todayIso: getLocalTodayIso(),
          });
          const { intervalDays, disc, mod, stage: resolvedStage, ...persistedSrs } = updated;
          return {
            result: {
              moduleId: rawModuleId,
              stage: resolvedStage,
              disciplineId: disc.id,
              moduleName: mod.name,
              srs: persistedSrs,
              intervalDays,
            },
          };
        });
        onMutated();
        reply(200, reviewed);
        return;
      }

      if (pathname === '/settings') {
        if (req.method === 'GET') {
          const state = store.readState();
          const current = isPlainObject(state.settings) ? state.settings : {};
          reply(200, {
            ...current,
            reviewSchedule: getReviewScheduleSettings(state),
          });
          return;
        }
        if (req.method !== 'PATCH') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        const body = await readJsonBody(req);
        const { result: updatedSettings } = await store.mutateState((draft) => {
          const nextSettings = validateAndMergeSettings(draft.settings, body);
          draft.settings = nextSettings;
          return { result: nextSettings };
        });
        onMutated();
        reply(200, updatedSettings);
        return;
      }

      reply(404, { ok: false, error: 'Rota não encontrada.' });
    } catch (err) {
      if (err instanceof ApiError) {
        reply(err.statusCode, { ok: false, error: err.message });
        return;
      }
      if (err && err.statusCode === 400) {
        reply(400, { ok: false, error: err.message });
        return;
      }
      console.error('[Pauta API] Erro ao processar requisição:', err?.message || err);
      reply(500, {
        ok: false,
        error: 'Falha ao persistir dados em disco.',
        cause: err?.message || 'Erro interno desconhecido.',
      });
    }
  };

  const listenersByHost = new Map();
  const errorsByHost = new Map();
  let activePort = port;
  let closed = false;
  let syncPromise = null;
  let syncPending = false;
  let syncTimer = null;

  async function syncHosts() {
    if (closed) return;
    if (syncPromise) {
      syncPending = true;
      return syncPromise;
    }
    syncPromise = (async () => {
      do {
        syncPending = false;
        if (closed) break;
        const desiredHosts = getBindHosts(hostsOverride);
        const desiredSet = new Set(desiredHosts);

        for (const [host, entry] of Array.from(listenersByHost.entries())) {
          if (!desiredSet.has(host)) {
            listenersByHost.delete(host);
            errorsByHost.delete(host);
            await closeServer(entry.server);
          }
        }

        for (const host of Array.from(errorsByHost.keys())) {
          if (!desiredSet.has(host)) {
            errorsByHost.delete(host);
          }
        }

        for (const host of desiredHosts) {
          if (listenersByHost.has(host) || closed) continue;
          const server = http.createServer(requestHandler);
          server.requestTimeout = 15000;
          server.headersTimeout = 10000;
          const targetPort = port === 0 ? activePort : port;
          server.on('connection', (socket) => {
            const remote = formatHostPort(socket.remoteAddress || 'unknown', socket.remotePort ?? '-');
            const localPort = socket.localPort ?? server.address()?.port ?? targetPort;
            appendAccessLog(`TCP_CONNECT from=${remote} to=${formatHostPort(host, localPort)}`);
          });
          server.on('clientError', (err, socket) => {
            const remote = formatHostPort(socket.remoteAddress || 'unknown', socket.remotePort ?? '-');
            const localPort = socket.localPort ?? server.address()?.port ?? targetPort;
            appendAccessLog(
              `CLIENT_ERROR from=${remote} to=${formatHostPort(host, localPort)} code=${err?.code || 'ERR'} msg=${err?.message || 'bad request'}`,
            );
            if (socket.writable && !socket.destroyed) {
              socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
            }
          });
          try {
            const boundPort = await listenOnHost(server, targetPort, host);
            if (closed) {
              await closeServer(server);
              break;
            }
            if (port === 0 && activePort === 0) activePort = boundPort;
            listenersByHost.set(host, { host, port: boundPort, server });
            errorsByHost.delete(host);
            appendAccessLog(`LISTEN host=${host} port=${boundPort}`);
          } catch (err) {
            const code = err?.code || 'LISTEN_ERROR';
            const message = err?.message || String(err);
            const prevErr = errorsByHost.get(host);
            errorsByHost.set(host, { host, code, message });
            if (!prevErr || prevErr.code !== code || prevErr.message !== message) {
              console.error(`[Pauta API] Não foi possível escutar em ${host}:${targetPort}: ${message}`);
            }
            await closeServer(server);
          }
        }
      } while (syncPending && !closed);
    })().finally(() => {
      syncPromise = null;
    });
    return syncPromise;
  }

  await syncHosts();

  if (watchInterfaces) {
    syncTimer = setInterval(() => {
      syncHosts().catch(() => {});
    }, 10000);
    syncTimer.unref?.();
  }

  return {
    get port() {
      const first = listenersByHost.values().next().value;
      return first ? first.port : port;
    },
    get hosts() {
      return Array.from(listenersByHost.keys());
    },
    get attemptedHosts() {
      return getBindHosts(hostsOverride);
    },
    get errors() {
      return Array.from(errorsByHost.values());
    },
    tokenFile,
    logFile,
    get isRunning() {
      return listenersByHost.size > 0;
    },
    syncHosts,
    readToken: () => apiToken,
    close: async () => {
      closed = true;
      if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
      }
      if (syncPromise) {
        try {
          await syncPromise;
        } catch {
          // ignore pending sync error on shutdown
        }
      }
      const entries = Array.from(listenersByHost.values());
      listenersByHost.clear();
      await Promise.all(entries.map(({ server }) => closeServer(server)));
    },
  };
}
