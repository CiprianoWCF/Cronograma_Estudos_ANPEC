import { app, BrowserWindow, Menu, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.setName('Cronograma ANPEC');

const sessionToken = crypto.randomBytes(32).toString('hex');
let mainWindow = null;
let serverHandle = null;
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
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildAppMenu();
    await createWindow();

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow();
      }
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
        { role: 'minimize', label: 'Minimizar' },
        { role: 'close', label: 'Fechar' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  if (!serverHandle) {
    const userDataDir = app.getPath('userData');
    migrateLegacyDataIfNeeded(userDataDir);
    serverHandle = await startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir: userDataDir,
      authToken: sessionToken,
    });
  }

  const localOrigin = new URL(serverHandle.url).origin;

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

  if (!webRequestHookRegistered) {
    webRequestHookRegistered = true;
    mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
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

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      if (new URL(url).origin !== localOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.on('will-redirect', (event, url) => {
    try {
      if (new URL(url).origin !== localOrigin) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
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

app.on('before-quit', () => {
  if (serverHandle?.server) {
    serverHandle.server.close();
    serverHandle = null;
  }
});
