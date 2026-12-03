import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const evidence = process.argv[2];
app.disableHardwareAcceleration();
app.setPath('userData', join(evidence, 'profile'));
app.on('window-all-closed', () => {});
void app.whenReady().then(async () => {
  try {
    const results = [];
    writeFileSync(join(evidence, 'index.html'), '<html><body></body></html>');
    for (const zoom of [1, 1.5]) {
      const win = new BrowserWindow({
        show: false,
        focusable: false,
        width: 960,
        height: 640,
        webPreferences: { offscreen: true, backgroundThrottling: false },
      });
      await win.loadFile(join(evidence, 'index.html'));
      win.webContents.setZoomFactor(zoom);
      await win.webContents.insertCSS(
        readFileSync(
          join(
            evidence,
            readdirSync(evidence).find((f) => f.endsWith('.css')),
          ),
          'utf8',
        ),
      );
      await win.webContents.executeJavaScript(
        readFileSync(join(evidence, 'renderer.js'), 'utf8'),
      );
      const config = readFileSync(join(evidence, 'config.json'), 'utf8');
      await win.webContents.executeJavaScript(
        `SocketPreview.mount((${config}).input)`,
      );
      results.push({
        zoom,
        ...(await win.webContents.executeJavaScript(
          `SocketPreview.exercise((${config}).input,(${config}).data)`,
        )),
      });
      writeFileSync(
        join(evidence, 'assertions-' + zoom + '.json'),
        JSON.stringify(results),
      );
      writeFileSync(
        join(evidence, `error-${zoom}.png`),
        (await win.webContents.capturePage()).toPNG(),
      );
      win.destroy();
    }
    writeFileSync(
      join(evidence, 'result.json'),
      JSON.stringify({ status: 'PASS', results }, null, 2),
    );
    app.quit();
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
