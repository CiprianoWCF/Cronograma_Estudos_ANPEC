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
} from '../public/js/fsrs.js';
import {
  REVIEW_STAGES,
  computeFsrsQueue,
  ensureModuleStageFsrsOnProgress,
  getItemReviewStage,
  getModuleStageStats,
  getReviewScheduleSettings,
  getWeekStart,
  moduleHasReviewStage,
  normalizeReviewStage,
  parseLocalDate,
  removeModuleFromFsrs,
  reviewModuleWithFsrs,
  toISODate,
} from '../public/js/state.js';

const MAX_BODY_BYTES = 5 * 1024 * 1024;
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

function readJsonBody(req) {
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
      };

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
        (!Number.isInteger(rs.weekdayIndex) || rs.weekdayIndex < 0 || rs.weekdayIndex > 4)
      ) {
        throw new ApiError(400, 'Campo "reviewSchedule.weekdayIndex" deve ser 0–4 ou "auto".');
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

  return next;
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
    const nextVal = current - take;
    if (nextVal <= 0) {
      delete bucket[discId];
    } else {
      bucket[discId] = nextVal;
    }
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
        if (req.method !== 'GET') {
          reply(405, { ok: false, error: 'Método não permitido.' });
          return;
        }
        reply(200, store.readState());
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
          const allowed = ['date', 'disciplineId', 'moduleId', 'phase', 'questionRef', 'difficulty', 'elapsedSeconds', 'note'];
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
        });
        reply(200, {
          todayIso: queue.todayIso,
          retention: queue.retention,
          pauseAprendendo: queue.pauseAprendendo,
          pausedAprendendoCount: queue.pausedAprendendoCount,
          disciplineId,
          stage: queue.activeStage,
          dueCount: queue.dueCount,
          totalScheduled: queue.totalScheduled,
          scheduledByStage: queue.scheduledByStage,
          dueByStage: queue.dueByStage,
          avgRetentionPct: queue.avgRetentionPct,
          overdue: queue.overdue.map(serializeModule),
          today: queue.today.map(serializeModule),
          upcoming7: queue.upcoming7.map(serializeModule),
          later: queue.later.map(serializeModule),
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
