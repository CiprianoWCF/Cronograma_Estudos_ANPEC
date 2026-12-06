import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createFreshAnpecState } from './public/js/anpec-catalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_REAL_DIR = fs.realpathSync(PUBLIC_DIR);
const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_BLOCKS = 10000;
const MAX_QUESTION_LOGS = 20000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_DISCIPLINES = new Set(['mat', 'est', 'micro', 'macro']);
const VALID_PHASES = new Set(['aprendendo', 'praticando']);
const VALID_STAGES = new Set(['aprendendo', 'praticando_l1', 'praticando_l2']);
const VALID_DIFFICULTIES = new Set(['facil', 'media', 'dificil']);

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = Object.freeze({
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendJson(res, statusCode, body, extraHeaders = {}) {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(json);
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateBlockItem(block) {
  if (!isPlainObject(block)) return false;
  if (typeof block.id !== 'string' || block.id.length === 0 || block.id.length > 128) return false;
  if (typeof block.date !== 'string' || !ISO_DATE_RE.test(block.date)) return false;
  if (block.kind !== 'study' && block.kind !== 'personal') return false;
  if (!Number.isInteger(block.startSlot) || !Number.isInteger(block.endSlot)) return false;
  if (block.startSlot < 0 || block.endSlot > 96 || block.startSlot >= block.endSlot) return false;
  if (typeof block.title !== 'string' || block.title.length > 500) return false;
  return true;
}

function validateQuestionLogItem(entry) {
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

function validateStatePayload(data) {
  if (!isPlainObject(data)) {
    return 'Corpo JSON inválido.';
  }
  if (data.version !== 2) {
    return 'Campo "version" deve ser 2.';
  }
  if (!isPlainObject(data.settings)) {
    return 'Campo "settings" deve ser um objeto.';
  }
  if (data.settings.startHour !== undefined || data.settings.endHour !== undefined) {
    const startHour = data.settings.startHour;
    const endHour = data.settings.endHour;
    if (
      !Number.isInteger(startHour) ||
      !Number.isInteger(endHour) ||
      startHour < 0 ||
      startHour > 23 ||
      endHour <= startHour ||
      endHour > 24
    ) {
      return 'Intervalo de horas em "settings" inválido.';
    }
  }
  if (
    data.settings.studentName !== undefined &&
    (typeof data.settings.studentName !== 'string' || data.settings.studentName.length > 120)
  ) {
    return 'Campo "settings.studentName" inválido.';
  }
  if (!isPlainObject(data.progress)) {
    return 'Campo "progress" deve ser um objeto.';
  }
  if (data.moduleReviews !== undefined && !isPlainObject(data.moduleReviews)) {
    return 'Campo "moduleReviews" deve ser um objeto.';
  }
  if (!Array.isArray(data.blocks)) {
    return 'Campo "blocks" deve ser um array.';
  }
  if (data.blocks.length > MAX_BLOCKS) {
    return 'Quantidade de blocos excede o limite permitido.';
  }
  for (let i = 0; i < data.blocks.length; i += 1) {
    if (!validateBlockItem(data.blocks[i])) {
      return `Bloco inválido na posição ${i}.`;
    }
  }
  if (data.history !== undefined) {
    if (!isPlainObject(data.history)) {
      return 'Campo "history" deve ser um objeto.';
    }
    for (const key of Object.keys(data.history)) {
      if (!ISO_DATE_RE.test(key)) {
        return 'Chave de histórico inválida.';
      }
      const year = Number(key.slice(0, 4));
      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return 'Ano de histórico fora do intervalo permitido.';
      }
    }
  }
  if (data.questionLogs !== undefined) {
    if (!Array.isArray(data.questionLogs)) {
      return 'Campo "questionLogs" deve ser um array.';
    }
    if (data.questionLogs.length > MAX_QUESTION_LOGS) {
      return 'Quantidade de registros de questões excede o limite permitido.';
    }
    for (let i = 0; i < data.questionLogs.length; i += 1) {
      if (!validateQuestionLogItem(data.questionLogs[i])) {
        return `Registro de questão inválido na posição ${i}.`;
      }
    }
  }
  return null;
}

function readRequestBody(req) {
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
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      resolve(Buffer.concat(chunks).toString('utf-8'));
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function serveStaticFile(reqPath, res) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  const relative = path.relative(PUBLIC_DIR, resolved);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    sendText(res, 403, 'Acesso negado.');
    return;
  }

  let realResolved;
  try {
    realResolved = fs.realpathSync(resolved);
  } catch {
    sendText(res, 404, 'Arquivo não encontrado.');
    return;
  }

  const realRelative = path.relative(PUBLIC_REAL_DIR, realResolved);
  if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
    sendText(res, 403, 'Acesso negado.');
    return;
  }

  if (fs.statSync(realResolved).isDirectory()) {
    sendText(res, 404, 'Arquivo não encontrado.');
    return;
  }

  const ext = path.extname(realResolved).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const stream = fs.createReadStream(realResolved);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendText(res, 500, 'Erro ao ler arquivo estático.');
    } else {
      res.destroy();
    }
  });
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
  });
  stream.pipe(res);
}

export function startServer({
  port = Number(process.env.PORT || 3456),
  host = '127.0.0.1',
  dataDir = process.env.PAUTA_DATA_DIR || path.join(__dirname, 'data'),
  authToken = null,
} = {}) {
  const dataFile = path.join(dataDir, 'pauta-data.json');
  const backupFile = path.join(dataDir, 'pauta-data.json.bak');
  let boundPort = port;
  let writeQueue = Promise.resolve();
  const sseClients = new Set();

  function runSerialized(task) {
    const result = writeQueue.then(task, task);
    writeQueue = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  function safeUnlink(filePath) {
    try {
      if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup errors
    }
  }

  function writeStateToDisk(payload) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const nonce = crypto.randomBytes(6).toString('hex');
    const tmpFile = `${dataFile}.${process.pid}.${nonce}.tmp`;
    const tmpBackupFile = `${backupFile}.${process.pid}.${nonce}.tmp`;
    try {
      fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
        flag: 'wx',
      });
      if (fs.existsSync(dataFile) && fs.lstatSync(dataFile).isFile()) {
        fs.copyFileSync(dataFile, tmpBackupFile);
        fs.chmodSync(tmpBackupFile, 0o600);
        fs.renameSync(tmpBackupFile, backupFile);
      }
      fs.renameSync(tmpFile, dataFile);
    } catch (err) {
      safeUnlink(tmpFile);
      safeUnlink(tmpBackupFile);
      throw err;
    }
  }

  function backupCorruptFileIfPresent() {
    try {
      if (fs.existsSync(dataFile) && fs.lstatSync(dataFile).isFile()) {
        const backupPath = `${dataFile}.bak-${Date.now()}`;
        fs.copyFileSync(dataFile, backupPath, fs.constants.COPYFILE_EXCL);
      }
    } catch {
      // ignore backup failures on best-effort preservation
    }
  }

  function ensureDataFile() {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(dataFile)) {
      writeStateToDisk(createFreshAnpecState());
      return;
    }
    try {
      const raw = fs.readFileSync(dataFile, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed || validateStatePayload(parsed) !== null) {
        backupCorruptFileIfPresent();
        writeStateToDisk(createFreshAnpecState());
      }
    } catch {
      backupCorruptFileIfPresent();
      writeStateToDisk(createFreshAnpecState());
    }
  }

  function readStateFromDisk() {
    ensureDataFile();
    const raw = fs.readFileSync(dataFile, 'utf-8');
    return JSON.parse(raw);
  }

  function mutateState(mutator) {
    return runSerialized(async () => {
      const current = readStateFromDisk();
      const draft = structuredClone(current);
      const outcome = await mutator(draft);
      const nextState =
        outcome && isPlainObject(outcome) && Object.prototype.hasOwnProperty.call(outcome, 'nextState')
          ? outcome.nextState
          : draft;
      const result =
        outcome && isPlainObject(outcome) && Object.prototype.hasOwnProperty.call(outcome, 'result')
          ? outcome.result
          : outcome;
      const validationError = validateStatePayload(nextState);
      if (validationError) {
        const err = new Error(validationError);
        err.statusCode = 400;
        throw err;
      }
      writeStateToDisk(nextState);
      return { state: nextState, result };
    });
  }

  function notifyStateChanged() {
    const payload = `event: state-updated\ndata: ${JSON.stringify({ updatedAt: new Date().toISOString() })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  ensureDataFile();

  const keepAliveTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25000);
  keepAliveTimer.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      const activePort = boundPort || server.address()?.port || port;
      const allowedHosts = new Set([
        `127.0.0.1:${activePort}`,
        `localhost:${activePort}`,
        `${String(host).toLowerCase()}:${activePort}`,
      ]);
      if (activePort === 80) {
        allowedHosts.add('127.0.0.1');
        allowedHosts.add('localhost');
      }

      const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
      if (!allowedHosts.has(rawHost)) {
        sendJson(res, 403, { ok: false, error: 'Host não autorizado.' });
        return;
      }

      if (authToken) {
        const providedToken = Array.isArray(req.headers['x-pauta-token'])
          ? req.headers['x-pauta-token'][0]
          : req.headers['x-pauta-token'];
        if (!timingSafeEqualStr(providedToken, authToken)) {
          sendJson(res, 403, { ok: false, error: 'Acesso não autorizado.' });
          return;
        }
      }

      let pathname;
      try {
        const reqUrl = new URL(req.url || '/', `http://${rawHost}`);
        pathname = decodeURIComponent(reqUrl.pathname);
      } catch {
        sendJson(res, 400, { ok: false, error: 'URL inválida.' });
        return;
      }

      if (pathname.startsWith('/api/')) {
        const allowedOrigins = new Set([
          `http://127.0.0.1:${activePort}`,
          `http://localhost:${activePort}`,
        ]);
        const originHeader = req.headers.origin;
        if (typeof originHeader === 'string' && !allowedOrigins.has(originHeader.toLowerCase())) {
          sendJson(res, 403, { ok: false, error: 'Origem não autorizada.' });
          return;
        }
        const fetchSite = req.headers['sec-fetch-site'];
        if (typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          sendJson(res, 403, { ok: false, error: 'Requisição cross-site bloqueada.' });
          return;
        }
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, app: 'cronograma-anpec', version: 2 });
        return;
      }

      if (pathname === '/api/events' && req.method === 'GET') {
        res.setTimeout(0);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      if (pathname === '/api/state' && req.method === 'GET') {
        const state = readStateFromDisk();
        sendJson(res, 200, state);
        return;
      }

      if (pathname === '/api/state' && req.method === 'PUT') {
        if (req.headers['x-pauta-request'] !== '1') {
          sendJson(res, 403, { ok: false, error: 'Cabeçalho de proteção ausente.' });
          return;
        }
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        if (!contentType.startsWith('application/json')) {
          sendJson(res, 415, { ok: false, error: 'Content-Type deve ser application/json.' });
          return;
        }

        const rawBody = await readRequestBody(req);
        let parsed;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          sendJson(res, 400, { ok: false, error: 'JSON malformado.' });
          return;
        }

        const validationError = validateStatePayload(parsed);
        if (validationError) {
          sendJson(res, 400, { ok: false, error: validationError });
          return;
        }

        await runSerialized(() => writeStateToDisk(parsed));
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        serveStaticFile(pathname, res);
        return;
      }

      sendText(res, 405, 'Método não permitido.');
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { ok: false, error: 'Arquivo excede o limite de 5MB.' }, { Connection: 'close' });
        return;
      }
      console.error('[Pauta] Erro no servidor:', err);
      sendJson(res, 500, { ok: false, error: 'Erro interno no servidor.' });
    }
  });

  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.on('close', () => {
    clearInterval(keepAliveTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // ignore close errors
      }
    }
    sseClients.clear();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      boundPort = actualPort;
      resolve({
        server,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        dataFile,
        backupFile,
        store: {
          dataFile,
          backupFile,
          readState: () => readStateFromDisk(),
          mutateState,
        },
        notifyStateChanged,
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer()
    .then(({ url, dataFile }) => {
      console.log(`Cronograma ANPEC rodando em ${url}`);
      console.log(`Dados salvos em ${dataFile}`);
    })
    .catch((err) => {
      console.error('[Pauta] Falha ao iniciar servidor:', err);
      process.exit(1);
    });
}
