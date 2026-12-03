// Run with `node scripts/check-studio-source-models.cjs`.
// oxlint-disable typescript/no-require-imports -- Electron CommonJS bootstrap.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function check(scratch) {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', path.join(scratch, 'profile'));
  await app.whenReady();
  const { build } = await import('vite');
  const { default: react } = await import('@vitejs/plugin-react');
  const output = path.join(scratch, 'renderer');
  await build({
    configFile: false,
    publicDir: false,
    base: './',
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [react()],
    build: {
      outDir: output,
      lib: {
        entry: path.join(__dirname, 'studio-source-models-probe.tsx'),
        formats: ['es'],
        fileName: () => 'probe.js',
      },
    },
  });
  const html = path.join(output, 'index.html');
  fs.writeFileSync(html, '<!doctype html><div id="root"></div><script type="module" src="probe.js"></script>');
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  window.webContents.on('console-message', (event) => {
    if (event.level === 'error') console.error(event.message);
  });
  try {
    await window.loadFile(html);
    const { cases, error } = await window.webContents.executeJavaScript(
      'Promise.resolve().then(() => window.verifySourceModelProjects()).then(cases => ({ cases }), e => ({ error: String(e.stack || e) }))',
    );
    if (error) throw Error(error);
    console.log(JSON.stringify({ cases }));
  } finally {
    window.destroy();
  }
}

if (process.versions.electron) {
  const { app } = require('electron');
  check(process.argv[2]).then(() => app.exit(0), (error) => {
    console.error(error);
    app.exit(1);
  });
} else {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-source-models-'));
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = require('node:child_process').spawnSync(require('electron'), [__filename, scratch], {
      env, windowsHide: true, stdio: 'inherit', timeout: 120000,
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
