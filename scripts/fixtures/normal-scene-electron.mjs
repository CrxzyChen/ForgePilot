import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
app.setPath('userData', join(root, 'profile'));
app
  .whenReady()
  .then(async () => {
    try {
      writeFileSync(
        join(root, 'index.html'),
        '<!doctype html><html><body></body></html>',
      );
      const window = new BrowserWindow({
        show: false,
        focusable: false,
        webPreferences: { backgroundThrottling: false },
      });
      await window.loadFile(join(root, 'index.html'));
      await window.webContents.executeJavaScript(
        readFileSync(join(root, 'renderer.js'), 'utf8'),
      );
      for (const row of JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      )) {
        const png = await window.webContents.executeJavaScript(
          `NormalScene.render(${JSON.stringify(row.geometry)},${JSON.stringify(row.normal)},${row.scale},${JSON.stringify(row.data)},0,${JSON.stringify(row.options)})`,
        );
        writeFileSync(
          join(root, `${row.name}.png`),
          Buffer.from(png.split(',')[1], 'base64'),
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
