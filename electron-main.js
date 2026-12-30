const { app, BrowserWindow, shell, Menu } = require('electron');
const { startServer } = require('./server');

let mainWindow = null;
let localServer = null;

async function createWindow() {
  process.env.USER_DATA_DIR = app.getPath('userData');
  const { server, port } = await startServer(0, '127.0.0.1');
  localServer = server;

  mainWindow = new BrowserWindow({
    width: 1300,
    height: 840,
    minWidth: 900,
    minHeight: 620,
    title: 'IPO Expected Profit — Mainboard & SME Tracker',
    backgroundColor: '#0b0f19',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Minimal clean menu (Reload, DevTools, Quit)
  const menu = Menu.buildFromTemplate([
    {
      label: 'App',
      submenu: [
        { role: 'reload', label: 'Refresh Window' },
        { role: 'toggleDevTools', label: 'Developer Tools' },
        { type: 'separator' },
        { role: 'quit', label: 'Exit' },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow).catch((err) => {
  console.error('Failed to launch IPO Expected Profit:', err);
  app.quit();
});

app.on('window-all-closed', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
