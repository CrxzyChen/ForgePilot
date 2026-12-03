import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
app.setPath('userData', join(root, 'profile'));
app.on('window-all-closed', () => {});
await app.whenReady().then(async () => {
  try {
    const results = [];
    for (const zoom of [1, 1.5]) {
      const win = new BrowserWindow({
        show: false,
        focusable: false,
        width: 960,
        height: 640,
        webPreferences: { backgroundThrottling: false, offscreen: true },
      });
      win.webContents.on('console-message', (_event, details) =>
        console.error(details.message),
      );
      await win.loadURL('data:text/html,<html><body></body></html>');
      win.webContents.setZoomFactor(zoom);
      const css = readdirSync(root).find((name) => name.endsWith('.css'));
      await win.webContents.insertCSS(
        readFileSync(join(root, css), 'utf8') +
          '\n#shadow-test{width:280px;max-width:100%;}',
      );
      await win.webContents.executeJavaScript(
        readFileSync(join(root, 'renderer.js'), 'utf8'),
      );
      await win.webContents.executeJavaScript('ShadowEditorFixture.mount()');
      results.push({
        zoom,
        ...(await win.webContents.executeJavaScript(
          'ShadowEditorFixture.exercise()',
        )),
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      writeFileSync(
        join(root, `editor-${zoom}.png`),
        (await win.webContents.capturePage()).toPNG(),
      );
      win.destroy();
    }
    writeFileSync(
      join(root, 'result.json'),
      JSON.stringify(
        {
          result: 'passed',
          scope:
            'real Electron component UI with fake IPC; actual command/MCP covered separately',
          results,
        },
        null,
        2,
      ),
    );
    app.quit();
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
