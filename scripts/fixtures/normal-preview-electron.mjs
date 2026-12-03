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
      for (const row of JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      )) {
        const data = await window.webContents.executeJavaScript(
          `NormalPreview.render(${JSON.stringify(row.geometry)},${JSON.stringify(row.normal)},${row.scale},${Boolean(row.reflect)},${Boolean(row.reset)},${JSON.stringify(row.imageAliases ?? [])})`,
        );
        writeFileSync(
          join(root, `${row.name}.png`),
          Buffer.from(data.split(',')[1], 'base64'),
        );
      }
      const first = JSON.parse(
        readFileSync(join(root, 'cases.json'), 'utf8'),
      )[0];
      const lifecycle = await window.webContents.executeJavaScript(
        `NormalPreview.lifecycle(${JSON.stringify(first.geometry)},${JSON.stringify(first.normal)})`,
      );
      writeFileSync(join(root, 'lifecycle.json'), JSON.stringify(lifecycle));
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
