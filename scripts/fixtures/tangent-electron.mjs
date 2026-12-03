import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
const compiled = process.argv[3] ?? root;
app.setPath('userData', join(compiled, 'profile'));
app
  .whenReady()
  .then(async () => {
    try {
      const window = new BrowserWindow({
        show: false,
        focusable: false,
        webPreferences: { backgroundThrottling: false },
      });
      await window.loadURL('data:text/html,<html><body></body></html>');
      const code = readFileSync(join(compiled, 'tangent.js'), 'utf8'),
        cases = JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'));
      await window.webContents.executeJavaScript(code);
      const result = await window.webContents.executeJavaScript(
        `(()=>{const run=input=>{const r=TangentFixture.prepareModelTangents(input);return {tangents:[...r.tangents],positions:[...r.positions],normals:[...r.normals],uvs:[...r.uvs]};};return ${JSON.stringify(cases)}.map(run);})()`,
      );
      const workerResult = await window.webContents.executeJavaScript(
        `new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(code)},';onmessage=e=>{try{postMessage(e.data.map(input=>{const r=TangentFixture.prepareModelTangents(input);return {tangents:[...r.tangents],positions:[...r.positions],normals:[...r.normals],uvs:[...r.uvs]};}));}catch(error){postMessage({error:String(error)});}}'],{type:'text/javascript'}));const worker=new Worker(url);worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data);};worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message));};worker.postMessage(${JSON.stringify(cases)});})`,
      );
      writeFileSync(
        join(root, 'electron.json'),
        JSON.stringify({ renderer: result, worker: workerResult }),
      );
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
