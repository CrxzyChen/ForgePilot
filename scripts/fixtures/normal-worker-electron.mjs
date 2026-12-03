import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
app.setPath('userData', join(root, 'profile'));
app
  .whenReady()
  .then(async () => {
    try {
      const window = new BrowserWindow({ show: false, focusable: false });
      await window.loadURL('data:text/html,<html></html>');
      const input = JSON.parse(readFileSync(join(root, 'input.json'), 'utf8')),
        code = readFileSync(input.workerPath, 'utf8');
      const result = await window.webContents.executeJavaScript(
        `new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(code)}],{type:'text/javascript'}));const worker=new Worker(url);const finish=()=>{worker.terminate();URL.revokeObjectURL(url);};worker.onmessage=e=>{finish();resolve(e.data);};worker.onerror=e=>{finish();reject(Error(e.message));};worker.postMessage({source:${JSON.stringify(input.source)},revision:1,materialSources:new Map(${JSON.stringify(input.materialSources)})});})`,
      );
      writeFileSync(join(root, 'reply.json'), JSON.stringify(result));
      window.destroy();
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
