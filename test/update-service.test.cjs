const test=require('node:test');
const assert=require('node:assert/strict');
const EventEmitter=require('node:events');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const url=require('node:url');

function fixture(publisherName){
  const handlers={};
  const updater=new EventEmitter();
  const calls=[];
  updater.checkForUpdates=async()=>updater.emit('update-available',{version:'4.2.1'});
  updater.downloadUpdate=async()=>{calls.push('download');updater.emit('update-downloaded');};
  updater.quitAndInstall=(silent,run)=>calls.push(['install',silent,run]);
  let choice=1;
  const dir=path.join(__dirname,'../app'), frame={url:url.pathToFileURL(path.join(dir,'index.html')).href};
  const win={isDestroyed:()=>false,webContents:{mainFrame:frame,send:()=>{}}};
  const mod={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(dir,'update-service.js'),'utf8'),{
    module:mod,__dirname:dir,process:{platform:'win32',resourcesPath:'/mock'},setImmediate:fn=>fn(),console,
    require:name=>({
      'node:fs':{readFileSync:()=>''},
      'node:path':path,'node:url':url,
      'js-yaml':{load:()=>({provider:'github',owner:'ahmedyasinofficial',repo:'POS-System',publisherName})},
      'electron-updater':{autoUpdater:updater}
    })[name]
  });
  const init=mod.exports.createUpdateService({app:{isPackaged:true},
    ipcMain:{handle:(channel,cb)=>{handlers[channel]=cb;}},
    dialog:{showMessageBox:async()=>({response:choice})},
    getWindow:()=>win
  });
  return {init,handlers,calls,updater,event:{sender:win.webContents,senderFrame:frame},choose:n=>{choice=n;}};
}
test('an unsigned installer does not expose in-app installation',()=>assert.equal(fixture(undefined).init,undefined));
test('a signed build downloads on request and installs only after restart confirmation',async()=>{
  const f=fixture(['Example Publisher']);
  assert.equal(f.init,true);
  assert.equal(f.updater.autoDownload,false);
  assert.equal(f.updater.autoInstallOnAppQuit,false);
  assert.equal((await f.handlers['pos-update:install']({})).ok,false);
  assert.equal((await f.handlers['pos-update:check'](f.event)).version,'4.2.1');
  assert.deepEqual(f.calls,[]);
  assert.equal((await f.handlers['pos-update:install'](f.event)).later,true);
  assert.deepEqual(f.calls,['download']);
  f.choose(0);
  assert.equal((await f.handlers['pos-update:install'](f.event)).restarting,true);
  assert.deepEqual(f.calls,['download',['install',false,true]]);
});
