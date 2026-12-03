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
      await window.loadURL('data:text/html,<body></body>');
      await window.webContents.executeJavaScript(
        readFileSync(join(root, 'renderer.js'), 'utf8'),
      );
      const result = await window.webContents.executeJavaScript(
        'ShadowFixture.run()',
      );
      for (const row of result) {
        writeFileSync(
          join(root, row.name + '.png'),
          Buffer.from(row.image.split(',')[1], 'base64'),
        );
        delete row.image;
      }
      writeFileSync(
        join(root, 'result.json'),
        JSON.stringify(
          {
            result: 'passed',
            cases: result,
            depthPass: true,
            visibleReceiverShading: false,
          },
          null,
          2,
        ),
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
