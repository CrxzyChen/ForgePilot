import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { NativeUiPublicationV2 } from '../../studio/contracts/native-ui-publication-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../studio/contracts/native-ui-view-v2.ts';

const input = process.argv[2]!;
const physicalDpi200 = process.argv.includes('--physical-dpi200');
assert(input, 'Pass the current font-profile-v2 result.json');
const prior = readJson<{ status: string; hashes: Record<string, string>; artifactHashes: Record<string, string>; cases: { details: { rendererInput: string } }[] }>(input);
assert.equal(prior.status, 'PASS');
for (const [path, hash] of Object.entries({ ...prior.hashes, ...prior.artifactHashes })) assert.equal(hashFile(path), hash, path);
const renderInput = readJson<{ frames: NativeUiPublicationV2[]; summary: NativeUiViewSummaryV2 }>(prior.cases[2]!.details.rendererInput);
const base = 'artifacts/engine-functional/r16-font-profile-renderer';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const source = (path: string) => JSON.stringify(resolve(path));
const fontPath = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
copyFileSync(fontPath, join(out, 'font.ttf'));
const inputs = new Set([process.argv[1]!, input, fontPath, 'package-lock.json']);
const generated: string[] = [join(out, 'font.ttf')];
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({ ...options, bundle: true, metafile: true, logLevel: 'silent' });
  Object.keys(result.metafile!.inputs).filter(p => p !== '<stdin>').forEach(p => inputs.add(p));
  generated.push(options.outfile!);
}
await bundle({ outfile: join(out, 'renderer.js'), platform: 'browser', stdin: { resolveDir: process.cwd(), contents: `
import { NativeUiPresentationResourcesV2 } from ${source('studio/electron/renderer/native-ui-resources-v2.ts')};
import { NativeUiPublicationReceiverV2 } from ${source('studio/presentation/native-ui-publication-v2.ts')};
import { NativeUiSurfaceV2 } from ${source('studio/electron/renderer/native-ui-surface-v2.ts')};
const input = ${JSON.stringify(renderInput)};
const check = (condition, message) => { if (!condition) throw Error(message); };
window.run = async () => {
 const bytes = new Uint8Array(await (await fetch('font.ttf')).arrayBuffer());
 const summary = input.summary;
 const read = async () => ({ token: summary.token, kind: 'font', mime: 'font/ttf', metadata: summary.font, bytes });
 const resources = new NativeUiPresentationResourcesV2(summary, read);
 await resources.load();
 const result = [];
 try {
  check(!${physicalDpi200} || devicePixelRatio === 2, 'ACTUAL_DPR_MISMATCH');
  for (const dpi of ${physicalDpi200 ? '[window.devicePixelRatio]' : '[1, 1.5, 2]'}) {
   const root = document.createElement('div'), expectedRoot = document.createElement('div');
   document.body.append(root, expectedRoot);
   const receiver = new NativeUiPublicationReceiverV2({ token: summary.token, documentSha256: summary.source.sha256, nodes: summary.nodes, observeWork: true });
   const expectedReceiver = new NativeUiPublicationReceiverV2({ token: summary.token, documentSha256: summary.source.sha256, nodes: summary.nodes, observeWork: true });
   const surface = new NativeUiSurfaceV2(root, resources), expectedSurface = new NativeUiSurfaceV2(expectedRoot, resources);
   try {
    const original = input.frames[0];
    surface.apply(receiver.apply(original), receiver, dpi);
    const replaced = structuredClone(original);
    const title = replaced.updates.find(n => n.id === 'title');
    const sourceText = title.text;
    title.text = '中文\\ufffd\\ufffd\\ufffd';
    expectedSurface.apply(expectedReceiver.apply(replaced), expectedReceiver, dpi);
    const actualNode = root.querySelector('[data-ui-id="title"]'), expectedNode = expectedRoot.querySelector('[data-ui-id="title"]');
    check(actualNode.getAttribute('aria-label') === sourceText, 'SOURCE_ACCESSIBILITY_MUTATED');
    check(receiver.node('title').text === sourceText, 'SOURCE_PUBLICATION_MUTATED');
    const actual = actualNode.querySelector('canvas'), expected = expectedNode.querySelector('canvas');
    check(actual.width === expected.width && actual.height === expected.height, 'GEOMETRY_MISMATCH');
    const a = actual.getContext('2d').getImageData(0,0,actual.width,actual.height).data;
    const b = expected.getContext('2d').getImageData(0,0,expected.width,expected.height).data;
    check(a.length === b.length && a.every((n,i) => n === b[i]), 'REPLACEMENT_PIXELS_MISMATCH');
    const ink = a.filter((n,i) => i%4 === 3 && n > 0).length;
    check(ink > 0, 'NO_INK');
    const before = JSON.stringify(surface.work);
    surface.apply(receiver.apply(input.frames[1]), receiver, dpi);
    check(JSON.stringify(surface.work) === before, 'UNCHANGED_FRAME_REBUILT');
    for (const publication of input.frames.slice(2)) surface.apply(receiver.apply(publication), receiver, dpi);
    check(receiver.node('title').text === '恢复', 'RESTORATION_FAILED');
    result.push({ dpi, ink, exactReplacementPixels: true, originalTextRetained: true, unchangedFrameReused: true });
   } finally {
    surface.dispose(); expectedSurface.dispose(); receiver.close(); expectedReceiver.close();
    check(surface.work.glyphs.leases === 0 && surface.work.glyphs.bytes === 0, 'RETIRED_GLYPH_LEASE');
    root.remove(); expectedRoot.remove();
   }
  }
  const stale = new NativeUiPresentationResourcesV2({ ...summary, font: { ...summary.font, bytes: 17772300, sha256: 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da' } }, read);
  let rejection;
  try { await stale.load(); } catch (error) { rejection = error.message; } finally { stale.dispose(); }
  check(rejection === 'NATIVE_UI_FONT_CHANGED', 'STALE_FONT_NOT_REJECTED');
  return { cases: result, browserDpr: devicePixelRatio, staleFont: rejection, work: resources.work };
 } finally {
  resources.dispose();
  check(!resources.work.fontRegistered && resources.work.sharedFont.registeredOwners === 0, 'FONT_NOT_RETIRED');
 }
};
` } });
const html = join(out, 'index.html');
writeFileSync(html, '<!doctype html><html><body><script src="renderer.js"></script></body></html>');
generated.push(html);
const main = join(out, 'main.cjs');
writeFileSync(main, `const { app, BrowserWindow, screen } = require('electron');
const { writeFileSync } = require('node:fs');
app.setPath('userData', ${JSON.stringify(join(out, 'user-data'))});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
 let win;
 try {
  const displays = screen.getAllDisplays().map(d => ({ id: d.id, scaleFactor: d.scaleFactor, bounds: d.bounds, workArea: d.workArea }));
  const matches = displays.filter(d => d.scaleFactor === 2);
  if (${physicalDpi200} && matches.length !== 1) throw Error('ACTUAL_200_PERCENT_MONITOR_REQUIRED');
  const selected = ${physicalDpi200} ? matches[0] : undefined;
  win = new BrowserWindow({ show: false, width: selected ? 960 : 1280, height: selected ? 620 : 720, ...(selected ? { x: selected.workArea.x + 16, y: selected.workArea.y + 16 } : {}), webPreferences: { contextIsolation: true, sandbox: true } });
  await win.loadFile(${JSON.stringify(html)});
  if (selected) win.showInactive();
  const actual = screen.getDisplayMatching(win.getBounds());
  if (selected && (actual.id !== selected.id || actual.scaleFactor !== 2 || win.webContents.getZoomFactor() !== 1)) throw Error('ACTUAL_200_PERCENT_WINDOW_REQUIRED');
  const result = await win.webContents.executeJavaScript('window.run()');
  writeFileSync(${JSON.stringify(join(out, 'render-result.json'))}, JSON.stringify({ status: 'PASS', versions: process.versions, environment: { displays, selected, actualDisplay: actual.id, zoomFactor: win.webContents.getZoomFactor(), bounds: win.getBounds(), physicalDpi200: ${physicalDpi200} }, ...result }, null, 2));
  app.exit(0);
 } catch (error) {
  writeFileSync(${JSON.stringify(join(out, 'render-result.json'))}, JSON.stringify({ status: 'FAIL', error: error.stack }, null, 2));
  app.exit(1);
 }
});`);
generated.push(main);
const electron = createRequire(import.meta.url)('electron') as string;
inputs.add(electron);
await runEngineGate('R16', 'r16-font-profile/2', physicalDpi200 ? 'font-profile-renderer-dpi200' : 'font-profile-renderer', physicalDpi200 ? 'ACTUAL_DPI200_ELECTRON_SURFACE_PIXELS_NOT_COMPLETE_STUDIO_JOURNEY' : 'REAL_ELECTRON_SURFACE_PIXELS_LOGICAL_SCALES_NOT_PHYSICAL_DPI', [{
 id: 'production-surface-source-text-replacement-pixels-cold-load-and-retirement',
 async run() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', d => stdout += d); child.stderr.on('data', d => stderr += d);
  const timer = setTimeout(() => child.kill(), 60000);
  let code;
  try { code = await new Promise<number | null>((done, reject) => { child.once('error', reject); child.once('exit', done); }); }
  finally { clearTimeout(timer); }
  const log = join(out, 'electron-command.json');
  writeFileSync(log, JSON.stringify({ command: [electron, main], code, stdout, stderr }, null, 2)); generated.push(log);
  const path = join(out, 'render-result.json'); generated.push(path);
  const result = readJson<{ status: string; cases: unknown[] }>(path);
  assert.equal(code, 0, JSON.stringify(result));
  assert.equal(result.status, 'PASS'); assert.equal(result.cases.length, physicalDpi200 ? 1 : 3);
  return { path, ...result };
 }
}], [...inputs], () => generated);
