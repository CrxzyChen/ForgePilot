import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
app.setPath('userData', join(root, 'profile'));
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
        readFileSync(join(root, 'renderer.js'), 'utf8'),
      );
      const input = JSON.parse(readFileSync(join(root, 'input.json'), 'utf8'));
      const results = await window.webContents.executeJavaScript(
        `BlendInstances.render(${JSON.stringify(input.rows)},${JSON.stringify(input.resources)})`,
      );
      for (const row of results)
        writeFileSync(
          join(root, `${row.name}-scene.png`),
          Buffer.from(row.png.split(',')[1], 'base64'),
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
