import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
app.setPath('userData', join(root, 'profile'));
void app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      show: false,
      focusable: false,
      width: 256,
      height: 256,
      webPreferences: { backgroundThrottling: false, sandbox: true },
    });
    try {
      writeFileSync(
        join(root, 'index.html'),
        '<!doctype html><html><body></body></html>',
      );
      await window.loadFile(join(root, 'index.html'));
      await window.webContents.executeJavaScript(
        readFileSync(join(root, 'renderer.js'), 'utf8'),
      );
      const results = [];
      for (const row of JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      )) {
        const { image, ...result } = await window.webContents.executeJavaScript(
          `DepthFixture.render(${JSON.stringify(row)})`,
        );
        writeFileSync(
          join(root, `${row.name}.png`),
          Buffer.from(image.split(',')[1], 'base64'),
        );
        results.push({ name: row.name, ...result });
      }
      await window.webContents.executeJavaScript('DepthFixture.dispose()');
      writeFileSync(
        join(root, 'gpu-results.json'),
        JSON.stringify(results, null, 2),
      );
      window.destroy();
      app.exit(0);
    } catch (error) {
      console.error(error);
      window.destroy();
      app.exit(1);
    }
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
