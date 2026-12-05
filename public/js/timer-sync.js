export const TIMER_STORAGE_KEY = 'anpec_timer_state_v1';
export const TIMER_CHANNEL_NAME = 'anpec-timer-sync';

export const DEFAULT_TIMER_STATE = Object.freeze({
  mode: 'stopwatch', // 'stopwatch' | 'pomo25' | 'pomo50'
  linkedBlockId: null,
  linkedBlockTitle: 'Sessão livre de estudo',
  accumulatedSeconds: 0,
  startedAtMs: null,
  running: false,
  completedCycle: false,
  updatedAt: 0,
});

export function getTargetSeconds(mode) {
  if (mode === 'pomo25') return 25 * 60;
  if (mode === 'pomo50') return 50 * 60;
  return 0;
}

export function computeElapsedSeconds(state, nowMs = Date.now()) {
  if (!state) return 0;
  const base = Math.max(0, Math.floor(Number(state.accumulatedSeconds || 0)));
  let total = base;
  if (state.running && state.startedAtMs) {
    total += Math.max(0, Math.floor((nowMs - Number(state.startedAtMs)) / 1000));
  }
  const target = getTargetSeconds(state.mode);
  if (target > 0) {
    return Math.min(target, total);
  }
  return total;
}

export function formatClock(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec || 0)));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function normalizeTimerState(raw) {
  const mode = raw?.mode === 'pomo25' || raw?.mode === 'pomo50' ? raw.mode : 'stopwatch';
  const linkedBlockId = typeof raw?.linkedBlockId === 'string' && raw.linkedBlockId ? raw.linkedBlockId : null;
  const linkedBlockTitle =
    typeof raw?.linkedBlockTitle === 'string' && raw.linkedBlockTitle.trim()
      ? raw.linkedBlockTitle.trim()
      : 'Sessão livre de estudo';
  const accumulatedSeconds = Math.max(0, Math.floor(Number(raw?.accumulatedSeconds || 0)));
  const running = Boolean(raw?.running);
  const startedAtMs = running && Number.isFinite(Number(raw?.startedAtMs)) ? Number(raw.startedAtMs) : null;
  const completedCycle = Boolean(raw?.completedCycle);
  const updatedAt = Number.isFinite(Number(raw?.updatedAt)) ? Number(raw.updatedAt) : 0;

  return {
    mode,
    linkedBlockId,
    linkedBlockTitle,
    accumulatedSeconds,
    startedAtMs: running && startedAtMs ? startedAtMs : null,
    running: running && Boolean(startedAtMs),
    completedCycle,
    updatedAt,
  };
}

export function readTimerSnapshot() {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TIMER_STATE };
    return normalizeTimerState(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TIMER_STATE };
  }
}

export function writeTimerSnapshot(nextState) {
  const normalized = normalizeTimerState({ ...nextState, updatedAt: Date.now() });
  try {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota/availability errors
  }
  return normalized;
}

export function createTimerChannel(onMessage) {
  let channel = null;
  if (typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel(TIMER_CHANNEL_NAME);
    channel.addEventListener('message', (event) => {
      if (event?.data && typeof event.data === 'object') {
        onMessage(event.data);
      }
    });
  }

  function handleStorage(event) {
    if (event.key !== TIMER_STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      onMessage({ type: 'state', state: normalizeTimerState(parsed) });
    } catch {
      // ignore malformed payloads
    }
  }
  window.addEventListener('storage', handleStorage);

  return {
    post(message) {
      if (channel) {
        try {
          channel.postMessage(message);
        } catch {
          // ignore closed channel errors
        }
      }
    },
    close() {
      window.removeEventListener('storage', handleStorage);
      if (channel) channel.close();
    },
  };
}
