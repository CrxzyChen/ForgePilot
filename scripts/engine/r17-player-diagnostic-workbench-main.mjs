// Visibility-only adapter for the real application; no replacement App, IPC or owners.
import { app } from 'electron';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
app.on('browser-window-created', (_event, window) => {
  window.once('ready-to-show', () => window.showInactive());
});
await import(pathToFileURL(resolve(process.env.AIGAME_STUDIO_ROOT, 'dist/electron/main/main.js')).href);
