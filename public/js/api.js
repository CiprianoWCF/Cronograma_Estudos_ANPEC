const statusEl = () => document.getElementById('save-status');

let saveTimer = null;
let pendingState = null;
let saveInFlight = false;
let queuedPayload = null;

export function hasPendingSave() {
  return saveInFlight || Boolean(saveTimer) || queuedPayload !== null;
}

function setStatus(text, className = '') {
  const el = statusEl();
  if (!el) return;
  el.textContent = text;
  el.className = `save-status ${className}`.trim();
}

export async function loadState() {
  const res = await fetch('/api/state', {
    cache: 'no-store',
    headers: { 'X-Pauta-Request': '1' },
  });
  if (!res.ok) {
    throw new Error(`Falha ao carregar dados (${res.status})`);
  }
  setStatus('Salvo localmente');
  return res.json();
}

export async function flushSave(state) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  pendingState = null;
  queuedPayload = JSON.stringify(state);
  setStatus('Salvando...', 'is-saving');

  if (saveInFlight) {
    return;
  }

  saveInFlight = true;
  try {
    while (queuedPayload !== null) {
      const bodyToSend = queuedPayload;
      queuedPayload = null;
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Pauta-Request': '1',
        },
        body: bodyToSend,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
    }
    setStatus('Salvo localmente');
  } catch (err) {
    console.error('[Pauta] Erro ao salvar:', err);
    setStatus('Erro ao salvar', 'is-error');
  } finally {
    saveInFlight = false;
  }
}

export function scheduleSave(state, immediate = false) {
  if (immediate) {
    return flushSave(state);
  }
  pendingState = state;
  setStatus('Salvando...', 'is-saving');
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (pendingState) {
      flushSave(pendingState);
    }
  }, 220);
  return Promise.resolve();
}

export function exportBackup(state) {
  const dateTag = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cronograma-anpec-backup-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_DISCIPLINES = new Set(['mat', 'est', 'micro', 'macro']);
const VALID_PHASES = new Set(['aprendendo', 'praticando']);
const VALID_STAGES = new Set(['aprendendo', 'praticando_l1', 'praticando_l2']);
const VALID_DIFFICULTIES = new Set(['facil', 'media', 'dificil']);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidQuestionLog(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.id !== 'string' || entry.id.length === 0 || entry.id.length > 128) return false;
  if (typeof entry.date !== 'string' || !ISO_DATE_RE.test(entry.date)) return false;
  if (!VALID_DISCIPLINES.has(entry.disciplineId)) return false;
  if (typeof entry.moduleId !== 'string' || entry.moduleId.length === 0 || entry.moduleId.length > 64) return false;
  if (!VALID_PHASES.has(entry.phase)) return false;
  if (entry.stage !== undefined && !VALID_STAGES.has(entry.stage)) return false;
  if (typeof entry.questionRef !== 'string' || entry.questionRef.trim().length === 0 || entry.questionRef.length > 80) return false;
  if (!VALID_DIFFICULTIES.has(entry.difficulty)) return false;
  if (
    entry.elapsedSeconds !== undefined &&
    (!Number.isInteger(entry.elapsedSeconds) || entry.elapsedSeconds < 0 || entry.elapsedSeconds > 86400)
  ) {
    return false;
  }
  if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.length > 500)) {
    return false;
  }
  if (entry.includeInReview !== undefined && typeof entry.includeInReview !== 'boolean') {
    return false;
  }
  return true;
}

function isValidBlock(block) {
  if (!isPlainObject(block)) return false;
  if (typeof block.id !== 'string' || block.id.length === 0 || block.id.length > 128) return false;
  if (typeof block.date !== 'string' || !ISO_DATE_RE.test(block.date)) return false;
  if (block.kind !== 'study' && block.kind !== 'personal') return false;
  if (!Number.isInteger(block.startSlot) || !Number.isInteger(block.endSlot)) return false;
  if (block.startSlot < 0 || block.endSlot > 96 || block.startSlot >= block.endSlot) return false;
  if (typeof block.title !== 'string' || block.title.length > 500) return false;
  return true;
}

export function readBackupFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || file.size > MAX_BACKUP_BYTES) {
      reject(new Error('Arquivo de backup excede o limite de 5 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (
          !isPlainObject(parsed) ||
          parsed.version !== 2 ||
          !isPlainObject(parsed.settings) ||
          !isPlainObject(parsed.progress) ||
          !Array.isArray(parsed.blocks) ||
          parsed.blocks.length > 10000
        ) {
          reject(new Error('Arquivo de backup inválido para o formato Cronograma ANPEC v2.'));
          return;
        }
        if (parsed.settings.startHour !== undefined || parsed.settings.endHour !== undefined) {
          const sh = parsed.settings.startHour;
          const eh = parsed.settings.endHour;
          if (!Number.isInteger(sh) || !Number.isInteger(eh) || sh < 0 || sh > 23 || eh <= sh || eh > 24) {
            reject(new Error('Horário inicial/final inválido no backup.'));
            return;
          }
        }
        if (!parsed.blocks.every(isValidBlock)) {
          reject(new Error('O backup contém blocos com formato inválido.'));
          return;
        }
        if (parsed.questionLogs !== undefined) {
          if (
            !Array.isArray(parsed.questionLogs) ||
            parsed.questionLogs.length > 20000 ||
            !parsed.questionLogs.every(isValidQuestionLog)
          ) {
            reject(new Error('O backup contém registros de questões inválidos.'));
            return;
          }
        }
        if (parsed.history !== undefined) {
          if (!isPlainObject(parsed.history)) {
            reject(new Error('Histórico inválido no backup.'));
            return;
          }
          for (const key of Object.keys(parsed.history)) {
            const year = Number(key.slice(0, 4));
            if (!ISO_DATE_RE.test(key) || !Number.isInteger(year) || year < 2000 || year > 2100) {
              reject(new Error('Datas do histórico fora do intervalo permitido no backup.'));
              return;
            }
          }
        }
        resolve(parsed);
      } catch {
        reject(new Error('Não foi possível ler o JSON do arquivo.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao abrir o arquivo.'));
    reader.readAsText(file, 'utf-8');
  });
}
