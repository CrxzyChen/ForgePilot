import { app, BrowserWindow, ipcMain } from 'electron';
import { readFileSync, writeFileSync, readdirSync, cpSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const [output, base, node] = process.argv.slice(2);
let root;
const worker = spawn(
  node,
  [resolve('scripts/fixtures/machine-editor-worker.ts'), '--stream'],
  {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  },
);
const pending = [];
let workerFailure;
const failWorker = (error) => {
  workerFailure = error;
  for (const entry of pending.splice(0)) {
    clearTimeout(entry.timer);
    entry.reject(error);
  }
};
worker.on('error', failWorker);
worker.on('exit', (code) => failWorker(Error('Morph worker exited: ' + code)));
worker.stderr.on('data', (chunk) => process.stderr.write(chunk));
createInterface({ input: worker.stdout }).on('line', (line) => {
  const entry = pending.shift();
  if (!entry) return failWorker(Error('Unexpected morph worker response'));
  clearTimeout(entry.timer);
  try {
    entry.resolve(JSON.parse(line));
  } catch (e) {
    entry.reject(e);
  }
});
app.on('will-quit', () => worker.kill());
app.setPath('userData', join(output, 'profile'));
app.on('window-all-closed', () => {});
writeFileSync(join(output, 'index.html'), '<html><body></body></html>');
writeFileSync(
  join(output, 'preload.cjs'),
  "const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('morphBridge',{call:(kind,args)=>ipcRenderer.invoke('morph-test',{kind,args})});",
);
ipcMain.handle('morph-test', (_e, message) => {
  if (workerFailure) throw workerFailure;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      failWorker(Error('Morph worker timed out: ' + message.kind));
      worker.kill();
    }, 15000);
    pending.push({ resolve, reject, timer });
    worker.stdin.write(JSON.stringify({ root, ...message }) + '\n');
  });
});
void app.whenReady().then(async () => {
  try {
    const results = [];
    for (const zoom of [1, 1.5]) {
      const started = Date.now();
      console.log('Morph editor: starting ' + zoom * 100 + '% transactions');
      root = join(output, 'project-' + zoom);
      cpSync(base, root, {
        recursive: true,
        filter: (p) =>
          !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
      });
      const compression = JSON.parse(
        readFileSync(join(output, 'config.json'), 'utf8'),
      ).compression;
      const lod = JSON.parse(
        readFileSync(join(output, 'config.json'), 'utf8'),
      ).lod;
      const boneRecipe = JSON.parse(
        readFileSync(join(output, 'config.json'), 'utf8'),
      ).boneRecipe;
      if (boneRecipe) {
        const sourcePath = JSON.parse(
          readFileSync(join(output, 'config.json'), 'utf8'),
        ).sourcePath;
        writeFileSync(
          join(root, sourcePath),
          readFileSync(
            resolve(
              'tests/fixtures/animation/deformation-strip.animation.json',
            ),
          ),
        );
      }
      if (!compression && !lod) {
        const scenePath = join(root, 'scenes/main.game.json');
        const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
        const mesh = scene.objects[0].components.find(
          (c) => c.type === 'render:mesh3d',
        );
        const morph = JSON.parse(
          readFileSync(join(root, mesh.data.morph.morphPath), 'utf8'),
        );
        mesh.data.morph.weights[morph.targets[0].id] = 0.35;
        writeFileSync(scenePath, JSON.stringify(scene, null, 2));
      }
      const w = new BrowserWindow({
        show: false,
        focusable: false,
        width: 960,
        height: 640,
        webPreferences: {
          preload: join(output, 'preload.cjs'),
          contextIsolation: true,
          backgroundThrottling: false,
          offscreen: true,
        },
      });
      await w.loadFile(join(output, 'index.html'));
      w.webContents.setZoomFactor(zoom);
      await w.webContents.insertCSS(
        readFileSync(
          join(
            output,
            readdirSync(output).find((n) => n.endsWith('.css')),
          ),
          'utf8',
        ) + '\n#morph-test{width:360px;max-width:100%;height:100vh;overflow:auto;}',
      );
      await w.webContents.executeJavaScript(
        readFileSync(join(output, 'renderer.js'), 'utf8'),
      );
      await w.webContents.executeJavaScript(
        'MorphEditorFixture.mount(' +
          readFileSync(join(output, 'config.json'), 'utf8') +
          ')',
      );
      if (lod) {
        results.push({
          zoom,
          ...(await w.webContents.executeJavaScript(
            boneRecipe
              ? 'MorphEditorFixture.exerciseBoneRecipe()'
              : 'MorphEditorFixture.exerciseLod()',
          )),
        });
        writeFileSync(
          join(output, 'lod-' + zoom + '.png'),
          (await w.webContents.capturePage()).toPNG(),
        );
        if (boneRecipe) {
          await w.webContents.executeJavaScript(`(async()=>{document.querySelector('[aria-label="骨骼裁减质量报告"]').scrollIntoView({block:'end'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));})()`);
          writeFileSync(join(output,'recipe-report-'+zoom+'.png'),(await w.webContents.capturePage()).toPNG());
        }
        w.destroy();
        console.log(
          'LOD editor passed ' +
            zoom * 100 +
            '% in ' +
            (Date.now() - started) +
            ' ms',
        );
        continue;
      }
      if (compression) {
        results.push({
          zoom,
          ...(await w.webContents.executeJavaScript(
            'MorphEditorFixture.exerciseCompression()',
          )),
        });
        writeFileSync(
          join(output, 'compression-' + zoom + '.png'),
          (await w.webContents.capturePage()).toPNG(),
        );
        w.destroy();
        console.log(
          'Compression editor passed ' +
            zoom * 100 +
            '% in ' +
            (Date.now() - started) +
            ' ms',
        );
        continue;
      }
      if (
        JSON.parse(readFileSync(join(output, 'config.json'), 'utf8')).retarget
      ) {
        results.push({
          zoom,
          ...(await w.webContents.executeJavaScript(
            JSON.parse(readFileSync(join(output, 'config.json'), 'utf8'))
              .profile
              ? 'MorphEditorFixture.exerciseProfile()'
              : 'MorphEditorFixture.exerciseRetarget()',
          )),
        });
        writeFileSync(
          join(output, 'retarget-' + zoom + '.png'),
          (await w.webContents.capturePage()).toPNG(),
        );
        w.destroy();
        console.log(
          'Morph retarget binding: passed ' +
            zoom * 100 +
            '% in ' +
            (Date.now() - started) +
            ' ms',
        );
        continue;
      }
      results.push({
        zoom,
        ...(await w.webContents.executeJavaScript(
          'MorphEditorFixture.exercise()',
        )),
      });
      writeFileSync(
        join(output, 'editor-' + zoom + '.png'),
        (await w.webContents.capturePage()).toPNG(),
      );
      Object.assign(
        results.at(-1),
        await w.webContents.executeJavaScript(
          'MorphEditorFixture.exerciseScene()',
        ),
      );
      writeFileSync(
        join(output, 'scene-' + zoom + '.png'),
        (await w.webContents.capturePage()).toPNG(),
      );
      Object.assign(
        results.at(-1),
        await w.webContents.executeJavaScript(
          'MorphEditorFixture.exerciseTargetCreation()',
        ),
      );
      Object.assign(
        results.at(-1),
        await w.webContents.executeJavaScript(
          'MorphEditorFixture.exerciseTargetMigration()',
        ),
      );
      await w.webContents.executeJavaScript(`(async () => {
        const panel = [...document.querySelectorAll('details')].find(d => d.querySelector('summary')?.textContent === '移除变形目标');
        panel.open = true; panel.scrollIntoView({block: 'start'});
        const control = panel.querySelector('select');
        const box = control.getBoundingClientRect();
        if (!panel.open || box.width <= 0 || box.right > innerWidth) throw Error('Migration panel geometry');
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      })()`);
      writeFileSync(
        join(output, 'migration-' + zoom + '.png'),
        (await w.webContents.capturePage()).toPNG(),
      );
      Object.assign(
        results.at(-1),
        await w.webContents.executeJavaScript(
          'MorphEditorFixture.exerciseResourceCreation()',
        ),
      );
      writeFileSync(
        join(output, 'created-' + zoom + '.png'),
        (await w.webContents.capturePage()).toPNG(),
      );
      w.destroy();
      console.log(
        'Morph editor: passed ' +
          zoom * 100 +
          '% in ' +
          (Date.now() - started) +
          ' ms',
      );
    }
    writeFileSync(
      join(output, 'result.json'),
      JSON.stringify({ passed: true, results }, null, 2),
    );
    app.quit();
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
