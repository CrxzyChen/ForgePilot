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
      await window.webContents.executeJavaScript(
        readFileSync(join(compiled, 'texture.js'), 'utf8'),
      );
      const samples = await window.webContents.executeJavaScript(
        'TextureSpaceFixture.sample()',
      );
      writeFileSync(join(root, 'samples.json'), JSON.stringify(samples));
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
