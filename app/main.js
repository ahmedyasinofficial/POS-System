const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('path');

// Hardware Acceleration & Performance Flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// Keep a global reference to prevent garbage collection
let mainWindow;
let inAppUpdates=false;

function createWindow() {
  // Set app icon
  const iconPath = path.join(__dirname, 'icon.ico');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    icon: iconPath,
    title: "Pets' Life Care — POS System",
    backgroundColor: '#0d1117',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      ...(inAppUpdates?{preload:path.join(__dirname,'update-preload.js')}:{}),
      webSecurity: false, // Allow local file access for localStorage
      spellcheck: false,  // Disable spellcheck red underlines in POS fields
      backgroundThrottling: false, // Prevent lag when window loses focus
    },
    show: false, // Don't show until ready to avoid flicker
  });

  // Load the HTML app
  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  // Show window when fully loaded
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Custom menu
  const menuTemplate = [
    {
      label: "Pets' Life Care",
      submenu: [
        { label: 'About', click: () => {
          const { dialog } = require('electron');
          dialog.showMessageBox(mainWindow, {
            type: 'info',
            icon: iconPath,
            title: "About Pets' Life Care POS",
            message: "Pets' Life Care — POS System v4.1",
            detail: "Developed by Ahmed Yasin\nahmedyasin.official4@gmail.com\n\nAll data stored locally.",
            buttons: ['OK']
          });
        }},
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() }
      ]
    },
    {
      // Edit menu — provides native Cut/Copy/Paste on Mac & Windows
      label: 'Edit',
      submenu: [
        { label: 'Undo',      accelerator: 'CmdOrCtrl+Z',       role: 'undo' },
        { label: 'Redo',      accelerator: 'Shift+CmdOrCtrl+Z', role: 'redo' },
        { type: 'separator' },
        { label: 'Cut',       accelerator: 'CmdOrCtrl+X',       role: 'cut' },
        { label: 'Copy',      accelerator: 'CmdOrCtrl+C',       role: 'copy' },
        { label: 'Paste',     accelerator: 'CmdOrCtrl+V',       role: 'paste' },
        { label: 'Select All',accelerator: 'CmdOrCtrl+A',       role: 'selectAll' },
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => mainWindow.reload() },
        { type: 'separator' },
        { label: 'Zoom In',  accelerator: 'CmdOrCtrl+=', click: () => mainWindow.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() + 0.5) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => mainWindow.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() - 0.5) },
        { label: 'Reset Zoom',accelerator: 'CmdOrCtrl+0', click: () => mainWindow.webContents.setZoomLevel(0) },
        { type: 'separator' },
        { label: 'Toggle Fullscreen', accelerator: 'F11', click: () => mainWindow.setFullScreen(!mainWindow.isFullScreen()) },
      ]
    },
    {
      label: 'Window',
      submenu: [
        { label: 'Minimize', accelerator: 'CmdOrCtrl+M', role: 'minimize' },
        { label: 'Close',    accelerator: 'CmdOrCtrl+W', role: 'close' },
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(menuTemplate);
  Menu.setApplicationMenu(menu);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  inAppUpdates=!!require('./update-service').createUpdateService({app,ipcMain,dialog,getWindow:()=>mainWindow});
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
