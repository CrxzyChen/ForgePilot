import { app, BrowserWindow, ipcMain } from 'electron';
import { readFileSync, writeFileSync, readdirSync, cpSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const [evidence, base, node] = process.argv.slice(2);
let root;
app.setPath('userData', join(evidence, 'profile'));
app.on('window-all-closed', () => {});
const preload = join(evidence, 'preload.cjs');
writeFileSync(join(evidence, 'index.html'), '<html><body></body></html>');
writeFileSync(
  preload,
  `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('machineBridge',{call:(kind,args)=>ipcRenderer.invoke('machine-test',{kind,args})});`,
);
ipcMain.handle('machine-test', (_event, message) => {
  const run = spawnSync(
    node,
    [resolve('scripts/fixtures/machine-editor-worker.ts')],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      input: JSON.stringify({ root, ...message }),
    },
  );
  if (run.status !== 0) throw Error(run.stderr);
  return JSON.parse(run.stdout);
});
void app.whenReady().then(async () => {
  try {
    const results = [];
    for (const zoom of [1, 1.5]) {
      root = join(evidence, 'project-' + zoom);
      cpSync(base, root, {
        recursive: true,
        filter: (p) =>
          !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
      });
      const config = JSON.parse(
        readFileSync(join(evidence, 'config.json'), 'utf8'),
      );
      const scenePath = join(root, config.scene),
        scene = JSON.parse(readFileSync(scenePath, 'utf8'));
      delete scene.objects
        .find((o) => o.id === config.objectId)
        .components.find((c) => c.id === config.componentId).data.eventBinding;
      writeFileSync(scenePath, JSON.stringify(scene));
      const win = new BrowserWindow({
        show: false,
        focusable: false,
        width: 960,
        height: 640,
        webPreferences: {
          preload,
          backgroundThrottling: false,
          offscreen: true,
        },
      });
      await win.loadFile(join(evidence, 'index.html'));
      win.webContents.setZoomFactor(zoom);
      const css = readdirSync(evidence).find((name) => name.endsWith('.css'));
      await win.webContents.insertCSS(
        readFileSync(join(evidence, css), 'utf8') +
          '\n#machine-test{width:280px;max-width:100%;}',
      );
      await win.webContents.executeJavaScript(
        readFileSync(join(evidence, 'renderer.js'), 'utf8'),
      );
      await win.webContents.executeJavaScript(
        'MachineEditorFixture.mount(' +
          readFileSync(join(evidence, 'config.json'), 'utf8') +
          ')',
      );
      results.push({
        zoom,
        ...(await win.webContents.executeJavaScript(
          process.env.AIGAME_EVENT_EDITOR_VISUAL_ONLY
            ? 'MachineEditorFixture.visualCheck()'
            : 'MachineEditorFixture.exercise()',
        )),
      });
      writeFileSync(
        join(evidence, 'editor-' + zoom + '.png'),
        (await win.webContents.capturePage()).toPNG(),
      );
      win.destroy();
    }
    writeFileSync(
      join(evidence, 'result.json'),
      JSON.stringify({ status: 'PASS', results }, null, 2),
    );
    app.quit();
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
