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
        width: 512,
        height: 512,
        webPreferences: { backgroundThrottling: false },
      });
      // Match Studio's file origin: imported image validation requires WebCrypto.
      writeFileSync(
        join(root, 'index.html'),
        '<!doctype html><html><body></body></html>',
      );
      await window.loadFile(join(root, 'index.html'));
      if (process.env.FORGEPILOT_TEST_SINGLE_SAMPLE === '1')
        await window.webContents.executeJavaScript(
          `(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,options){return original.call(this,kind,kind==='webgl2'?{...options,antialias:false}:options)}})()`,
        );
      await window.webContents.executeJavaScript(
        readFileSync(join(compiled, 'renderer.js'), 'utf8'),
      );
      for (const row of JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      )) {
        const data = await window.webContents.executeJavaScript(
          `LightingFixture.render(${JSON.stringify(row.geometry)},${row.distance},${JSON.stringify(row.lighting)},${JSON.stringify(row.images ?? {})},${JSON.stringify(row.pbr ?? {})},${JSON.stringify(row.pbrMaps ?? {})},${row.yaw ?? 0},${row.pitch ?? 0},${JSON.stringify(row.blendMaterials ?? [])})`,
        );
        writeFileSync(
          join(root, `${row.name}-editor.png`),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
      for (const row of JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      ).filter((row) => row.scene)) {
        const data = await window.webContents.executeJavaScript(
          `LightingFixture.renderScene(${JSON.stringify(row.geometry)},${JSON.stringify(row.sceneNormal ?? [128, 128, 255, 255])},null,${JSON.stringify(row.sceneData)},${row.yaw ?? 0},${JSON.stringify(row.sceneOptions)})`,
        );
        writeFileSync(
          join(root, `${row.name}-scene.png`),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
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
