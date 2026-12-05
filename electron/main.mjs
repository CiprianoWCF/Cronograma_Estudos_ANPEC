import { app, BrowserWindow, clipboard, dialog, globalShortcut, Menu, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server.mjs';
import { startLocalApi } from './local-api.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.setName('Cronograma ANPEC');

const sessionToken = crypto.randomBytes(32).toString('hex');
let mainWindow = null;
let timerWidgetWindow = null;
let serverHandle = null;
let localApiHandle = null;
let webRequestHookRegistered = false;

function migrateLegacyDataIfNeeded(userDataDir) {
  const targetFile = path.join(userDataDir, 'pauta-data.json');
  if (fs.existsSync(targetFile)) return;

  const legacyFile = path.join(app.getPath('appData'), 'Pauta ANPEC', 'pauta-data.json');
  try {
    const stat = fs.lstatSync(legacyFile);
    if (!stat.isFile()) return;
    fs.mkdirSync(userDataDir, { recursive: true, mode: 0o700 });
    fs.copyFileSync(legacyFile, targetFile, fs.constants.COPYFILE_EXCL);
  } catch {
    // ignore missing/symlinked legacy file or existing target
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (timerWidgetWindow && !timerWidgetWindow.isDestroyed()) {
      timerWidgetWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildAppMenu();
    await createWindow();

    try {
      globalShortcut.register('CommandOrControl+Shift+T', () => {
        openTimerWidgetWindow({ initialHash: '#interrupt' }).catch((err) => {
          console.error('[Pauta] Falha ao acionar atalho do widget:', err);
        });
      });
    } catch {
      // ignore global shortcut registration conflicts
    }

    app.on('activate', async () => {
      await focusOrCreateMainWindow();
    });
  });
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: 'Sobre o Cronograma ANPEC' },
              { type: 'separator' },
              { role: 'hide', label: 'Ocultar' },
              { role: 'hideOthers', label: 'Ocultar Outros' },
              { role: 'unhide', label: 'Mostrar Tudo' },
              { type: 'separator' },
              { role: 'quit', label: 'Sair do Cronograma ANPEC' },
            ],
          },
        ]
      : []),
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar Tudo' },
      ],
    },
    {
      label: 'Visualizar',
      submenu: [
        { role: 'reload', label: 'Recarregar' },
        { role: 'forceReload', label: 'Forçar Recarregamento' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Tamanho Real' },
        { role: 'zoomIn', label: 'Aumentar Zoom' },
        { role: 'zoomOut', label: 'Diminuir Zoom' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tela Cheia' },
      ],
    },
    {
      label: 'Janela',
      submenu: [
        {
          label: 'Widget do Cronômetro',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => {
            openTimerWidgetWindow().catch((err) => {
              console.error('[Pauta] Falha ao abrir widget:', err);
            });
          },
        },
        {
          label: 'API Local (porta 8080)...',
          click: () => {
            showLocalApiStatusDialog().catch((err) => {
              console.error('[Pauta] Falha ao exibir status da API local:', err);
            });
          },
        },
        { type: 'separator' },
        { role: 'minimize', label: 'Minimizar' },
        { role: 'close', label: 'Fechar' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function ensureServerRunning() {
  const userDataDir = app.getPath('userData');
  if (!serverHandle) {
    migrateLegacyDataIfNeeded(userDataDir);
    serverHandle = await startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: userDataDir,
      authToken: sessionToken,
    });
  }
  if (!localApiHandle) {
    try {
      localApiHandle = await startLocalApi({
        port: 8080,
        dataDir: userDataDir,
        store: serverHandle.store,
        onMutated: () => {
          serverHandle?.notifyStateChanged?.();
        },
      });
    } catch (err) {
      console.error('[Pauta] Falha ao iniciar API local na porta 8080:', err?.message || err);
    }
  }
  return new URL(serverHandle.url).origin;
}

async function showLocalApiStatusDialog() {
  await localApiHandle?.syncHosts?.().catch(() => {});
  const userDataDir = app.getPath('userData');
  const tokenFile = localApiHandle?.tokenFile || path.join(userDataDir, 'api-token');
  const logFile = localApiHandle?.logFile || path.join(userDataDir, 'api-access.log');
  const active = Boolean(localApiHandle?.isRunning);
  const endpoints = active
    ? localApiHandle.hosts
        .map((host) => `• http://${host.includes(':') ? `[${host}]` : host}:${localApiHandle.port}`)
        .join('\n')
    : '• Nenhum endereço ativo';
  const errorLines =
    localApiHandle?.errors?.length > 0
      ? `\nAvisos:\n${localApiHandle.errors.map((e) => `• ${e.host}: ${e.message}`).join('\n')}`
      : '';

  const message = active
    ? `API Local ativa na porta ${localApiHandle.port}`
    : 'API Local indisponível (porta 8080 ocupada ou erro ao iniciar)';
  const detail = [
    `Endereços em escuta:\n${endpoints}`,
    `Arquivo do token Bearer (permissão 600):\n${tokenFile}`,
    `Log de conexões e respostas:\n${logFile}`,
    'Use o botão "Copiar Token" ou leia o arquivo acima quando precisar configurar o assistente.',
  ].join('\n\n') + errorLines;

  const canCopy = typeof localApiHandle?.readToken === 'function';
  const buttons = canCopy ? ['Fechar', 'Copiar Token'] : ['Fechar'];
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const result = await dialog.showMessageBox(parent, {
    type: active ? 'info' : 'warning',
    title: 'API Local — Cronograma ANPEC',
    message,
    detail,
    buttons,
    defaultId: 0,
    cancelId: 0,
  });

  if (canCopy && result.response === 1) {
    clipboard.writeText(localApiHandle.readToken());
  }
}

function registerSessionTokenHook(targetSession, localOrigin) {
  if (webRequestHookRegistered) return;
  webRequestHookRegistered = true;
  targetSession.webRequest.onBeforeSendHeaders(
    { urls: [`${localOrigin}/*`] },
    (details, callback) => {
      try {
        if (new URL(details.url).origin === localOrigin) {
          callback({
            requestHeaders: {
              ...details.requestHeaders,
              'X-Pauta-Token': sessionToken,
            },
          });
          return;
        }
      } catch {
        // ignore malformed URLs
      }
      callback({ requestHeaders: details.requestHeaders });
    },
  );
}

function attachOriginNavigationLock(contents, localOrigin) {
  contents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== localOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  contents.on('will-redirect', (event, url) => {
    try {
      if (new URL(url).origin !== localOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
}

async function focusOrCreateMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    await createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function resizeWidgetWindow(width, height) {
  if (!timerWidgetWindow || timerWidgetWindow.isDestroyed()) return;
  const bounds = timerWidgetWindow.getBounds();
  if (bounds.width === width && bounds.height === height) return;
  const rightEdge = bounds.x + bounds.width;
  const nextX = Math.max(0, rightEdge - width);
  timerWidgetWindow.setResizable(true);
  timerWidgetWindow.setBounds({ x: nextX, y: bounds.y, width, height }, true);
  timerWidgetWindow.setResizable(false);
}

async function openTimerWidgetWindow({ initialHash = '' } = {}) {
  const localOrigin = await ensureServerRunning();
  const wantExpanded = initialHash === '#expanded' || initialHash === '#interrupt';
  const width = wantExpanded ? 368 : 316;
  const height = wantExpanded ? 496 : 176;

  if (timerWidgetWindow && !timerWidgetWindow.isDestroyed()) {
    if (timerWidgetWindow.isMinimized()) timerWidgetWindow.restore();
    if (initialHash) {
      resizeWidgetWindow(width, height);
      await timerWidgetWindow.loadURL(`${localOrigin}/timer-widget.html${initialHash}`);
    }
    timerWidgetWindow.show();
    timerWidgetWindow.focus();
    return;
  }

  const workArea = screen.getPrimaryDisplay().workArea;
  const x = Math.round(workArea.x + workArea.width - width - 20);
  const y = Math.round(workArea.y + 20);

  timerWidgetWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    backgroundColor: '#111827',
    title: 'Cronômetro ANPEC',
    show: false,
    icon: path.join(__dirname, '..', 'public', 'assets', 'app-icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  timerWidgetWindow.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') {
    timerWidgetWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  registerSessionTokenHook(timerWidgetWindow.webContents.session, localOrigin);
  attachOriginNavigationLock(timerWidgetWindow.webContents, localOrigin);

  timerWidgetWindow.webContents.on('did-navigate-in-page', (_event, url) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin === localOrigin && parsed.pathname === '/timer-widget.html') {
        const exp = parsed.hash === '#expanded' || parsed.hash === '#interrupt';
        resizeWidgetWindow(exp ? 368 : 316, exp ? 496 : 176);
      }
    } catch {
      // ignore invalid URLs
    }
  });

  timerWidgetWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin === localOrigin && parsed.pathname === '/') {
        focusOrCreateMainWindow().catch((err) => {
          console.error('[Pauta] Falha ao restaurar janela principal:', err);
        });
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  timerWidgetWindow.once('ready-to-show', () => {
    timerWidgetWindow?.show();
  });

  timerWidgetWindow.on('closed', () => {
    timerWidgetWindow = null;
  });

  await timerWidgetWindow.loadURL(`${localOrigin}/timer-widget.html${initialHash}`);
}

async function createWindow() {
  const localOrigin = await ensureServerRunning();

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Cronograma ANPEC',
    backgroundColor: '#F7F8FA',
    show: false,
    icon: path.join(__dirname, '..', 'public', 'assets', 'app-icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  registerSessionTokenHook(mainWindow.webContents.session, localOrigin);
  attachOriginNavigationLock(mainWindow.webContents, localOrigin);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin === localOrigin && parsed.pathname === '/timer-widget.html') {
        openTimerWidgetWindow({ initialHash: parsed.hash }).catch((err) => {
          console.error('[Pauta] Falha ao abrir widget:', err);
        });
        return { action: 'deny' };
      }
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        parsed.origin !== localOrigin
      ) {
        shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(serverHandle.url);
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', () => {
  if (localApiHandle) {
    localApiHandle.close().catch(() => {});
    localApiHandle = null;
  }
  if (serverHandle?.server) {
    serverHandle.server.close();
    serverHandle = null;
  }
});
