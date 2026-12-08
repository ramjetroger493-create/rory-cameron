const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

let mainWindow = null;
let staticServer = null;

function isDevMode() {
  return Boolean(process.env.VITE_DEV_SERVER_URL) || process.argv.includes('--dev');
}

function startDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      const safePath = path.normalize(reqUrl).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath);

      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      staticServer = server;
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function sendMenuCommand(command) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('menu-command', command);
  }
}

function buildAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Open STL Figure...',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuCommand('open-stl'),
        },
        { type: 'separator' },
        {
          label: 'Export Mould Half A (.stl)',
          click: () => sendMenuCommand('export-half-a'),
        },
        {
          label: 'Export Mould Half B (.stl)',
          click: () => sendMenuCommand('export-half-b'),
        },
        {
          label: 'Export Pour Plug (.stl)',
          click: () => sendMenuCommand('export-plug'),
        },
        {
          label: 'Export Complete Plate (.stl)',
          accelerator: 'CmdOrCtrl+E',
          click: () => sendMenuCommand('export-plate'),
        },
        { type: 'separator' },
        {
          label: 'Compile to Windows .EXE (Local & Cloud)...',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => sendMenuCommand('open-compiler'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Assembly View', click: () => sendMenuCommand('view-assembly') },
        { label: 'Cutaway View', click: () => sendMenuCommand('view-cutaway') },
        { label: 'Cast Toy Preview', click: () => sendMenuCommand('view-cast') },
        { label: 'Print Plate View', click: () => sendMenuCommand('view-plate') },
        { type: 'separator' },
        { label: 'Toggle Exploded View', click: () => sendMenuCommand('toggle-explode') },
        { label: 'Toggle Control Dock', click: () => sendMenuCommand('toggle-dock') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'Rotocast Studio',
    backgroundColor: '#101318',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  buildAppMenu();

  if (isDevMode()) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:3000';
    await mainWindow.loadURL(devUrl);
  } else {
    const distDir = path.join(__dirname, '..', 'dist');
    const url = await startDistServer(distDir);
    await mainWindow.loadURL(url);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('open-stl-dialog', async () => {
  const targetWindow = mainWindow || BrowserWindow.getFocusedWindow();
  const { canceled, filePaths } = await dialog.showOpenDialog(targetWindow, {
    title: 'Open STL Toy Figure',
    properties: ['openFile'],
    filters: [{ name: 'STL Mesh Files', extensions: ['stl', 'STL'] }],
  });

  if (canceled || !filePaths.length) {
    return null;
  }

  const filePath = filePaths[0];
  const buffer = await fs.promises.readFile(filePath);
  return {
    name: path.basename(filePath),
    data: new Uint8Array(buffer),
  };
});

app.whenReady().then(() => {
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
});
