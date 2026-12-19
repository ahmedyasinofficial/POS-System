'use strict';

const fs = require('node:fs');
const path = require('node:path');

// No remote text or URL from the renderer controls which executable is installed.
// Unsigned bootstrap builds keep the old, manual download path.
function createUpdateService({app, ipcMain, dialog, getWindow}) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  let config;
  try {
    const configPath = path.join(process.resourcesPath, 'app-update.yml');
    config = require('js-yaml').load(fs.readFileSync(configPath, 'utf8'));
  } catch { return; }
  const publishers = Array.isArray(config?.publisherName) ? config.publisherName : [config?.publisherName];
  if (!publishers.length || publishers.some(x => typeof x !== 'string' || !x.trim())) return;
  if (config?.provider !== 'github' || config.owner !== 'ahmedyasinofficial' || config.repo !== 'POS-System') return;

  const {autoUpdater} = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  let available, downloaded = false, busy = false;
  autoUpdater.on('error', error => console.warn('POS update failed:', error.message));
  autoUpdater.on('update-available', info => { available = info.version; });
  autoUpdater.on('update-not-available', () => { available = undefined; });
  autoUpdater.on('update-downloaded', () => { downloaded = true; });
  autoUpdater.on('download-progress', progress => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('pos-update:progress', Math.min(100, Math.max(0, Math.round(progress.percent))));
  });
  function trusted(event) {
    const win = getWindow();
    return win && !win.isDestroyed() && event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame.url === require('node:url').pathToFileURL(path.join(__dirname, 'index.html')).href;
  }
  ipcMain.handle('pos-update:check', async event => {
    if (!trusted(event)) return {available:false};
    if (busy || downloaded) return {available:!!available, version:available, downloaded};
    try {
      await autoUpdater.checkForUpdates();
      return {available:!!available, version:available};
    } catch { return {available:false, error:true}; }
  });
  ipcMain.handle('pos-update:install', async event => {
    if (!trusted(event) || !available || busy) return {ok:false};
    busy = true;
    try {
      if (!downloaded) await autoUpdater.downloadUpdate();
      if (!downloaded) return {ok:false};
      const win = getWindow();
      if (!win || win.isDestroyed()) return {ok:false};
      const {response} = await dialog.showMessageBox(win, {
        type:'question', title:'Update downloaded',
        message:'Restart Pets Life Care to install the update?',
        detail:'Finish any open sale first. The update replaces the app, not your saved stock or sales.',
        buttons:['Restart and install', 'Later'], defaultId:1, cancelId:1
      });
      if (response!==0) return {ok:true, later:true};
      setImmediate(() => autoUpdater.quitAndInstall(false, true));
      return {ok:true, restarting:true};
    } catch { return {ok:false}; }
    finally { busy = false; }
  });
  return true;
}
module.exports = {createUpdateService};
