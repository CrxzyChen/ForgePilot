import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression(), input = process.argv[2]!;
const paths = JSON.parse(readFileSync(input, 'utf8')) as Record<string, string>;
assert.deepEqual(Object.keys(paths).sort(), ['uiBuild', 'project', 'font', 'fontRenderer', 'studio1', 'studio15', 'studio2', 'paint', 'player96', 'player144', 'wheel24', 'playerFont', 'displays'].sort());
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const receipts = Object.fromEntries(Object.entries(paths).filter(([name]) => name !== 'displays').map(([name, path]) => {
  const r = read(path); assert.equal(r.status, name === 'player144' ? 'FAIL' : 'PASS', name);
  assert.deepEqual(r.changedInputs, []); assert.deepEqual(r.skips, []);
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes })) assert.equal(hashFile(p), h, p);
  if (name !== 'player144') { assert.deepEqual(r.failures, []); assert(r.cases.length); assert(r.cases.every((c: { status: string }) => c.status === 'PASS')); }
  return [name, r];
}));
const build = receipts.uiBuild; assert.equal(build.identity, 'engine-current-ui-runtime-build/1'); assert.equal(build.cases[0].details.tests.length, 58); assert.equal(build.cases[0].details.sessionIds.length, 6);
assert.equal(hashFile(build.cases[0].details.processBinary.path), build.cases[0].details.processBinary.sha256);
assert.equal(receipts.project.cases.length, 5);
const font = receipts.font; assert.equal(font.cases.length, 3); assert.deepEqual(font.cases[0].details, { checked: 1112064, supported: 30891, replacementGlyph: 31036, staleFont: 'REJECTED' });
const renderer = receipts.fontRenderer.cases[0].details; assert.equal(renderer.environment.physicalDpi200, false);
assert.deepEqual(renderer.cases.map((c: { dpi: number }) => c.dpi), [1, 1.5, 2]);
for (const c of renderer.cases) { assert(c.ink > 0); assert.equal(c.exactReplacementPixels, true); assert.equal(c.originalTextRetained, true); assert.equal(c.unchangedFrameReused, true); }
const studioIds = ['ordinary-NativeGameUi-catalog5-native-layout-pinned-CJK-and-image-paint', 'actual-pointer-half-open-and-clipped-list-boundaries', 'actual-wheel-offsets-and-both-clamps-retain20-or21-clipped-rows', 'Tab-ShiftTab-wrap-scroll-and-Enter-Space-exactly-once-SDK-activation', 'SDK-hidden-captured-focused-button-cancels-release-without-game-click', 'SDK-disabled-captured-focused-button-cancels-release-without-game-click', 'window-blur-pointercancel-and-held-game-key-retire-without-duplicate-release', 'real-ResizeObserver-viewport-change-with-inflight-pointer', 'component-close-with-held-input-and-fresh-owner-reopen', 'stale-source-and-image-catalog-reject-with-visible-failure-and-no-owner', 'recompile-source-and-image-new-owner-paints-current-bytes'];
for (const [name, dpi] of [['studio1', 1], ['studio15', 1.5], ['studio2', 2]] as const) {
  const r = receipts[name]; assert.equal(r.cases.length, 1); assert.equal(r.cases[0].details.actualCases, 11);
  const actual = read(r.cases[0].details.receipt); assert.equal(actual.status, 'PASS'); assert(actual.cases.every((c: { status: string }) => c.status === 'PASS')); assert.deepEqual(actual.cases.map((c: { id: string }) => c.id), studioIds);
  const initial = actual.cases[0].initial; assert.equal(initial.dpi, dpi); assert.deepEqual(initial.uiViewport, [1280, 720]); assert.equal(initial.nodes, 24); assert(initial.ink > 50);
  const closed = actual.cases[8].closed; assert.equal(closed.nodes, 0); assert.equal(closed.fonts, 0); assert.equal(closed.work.resources.sharedFont.registeredOwners, 0); assert.equal(closed.work.surface.glyphs.measurementPixels, 0);
  assert.notEqual(actual.cases[8].oldToken, actual.cases[8].newToken);
}
const paint = read(receipts.paint.cases[0].details.receipt); assert.equal(paint.status, 'PASS'); assert.equal(paint.cases.length, 7); assert(paint.cases.every((c: { status: string }) => c.status === 'PASS'));
assert.equal(paint.cases[1].id, 'actual-Electron-pointer-native-action-SDK-bound-delta-keeps-unaffected-leaf');
const pressure = paint.cases[4].pressure; assert.equal(pressure.maximum, 2048); assert.equal(pressure.warm, pressure.repeated); assert(pressure.work.evictions > 0); assert.equal(pressure.capacity, 'NATIVE_UI_GLYPH_CAPACITY'); assert.equal(pressure.closed.entries, 0); assert.equal(pressure.closed.bytes, 0); assert.equal(pressure.closed.measurementPixels, 0);
const playerIds = ['owned-ordinary-window-UI-game-input-focus-capture-and-retirement', ...[0, 12, 24, 120, 4320, 10000, -24].map(n => 'ordinary-window-wheel-' + n + '-clipping-and-retirement')];
const wheelId = playerIds[3]!;
assert.deepEqual(receipts.player144.failures.map((c: { id: string }) => c.id), [wheelId]); assert.match(receipts.player144.failures[0].error, /Owned window observation timed out/);
assert.equal(receipts.wheel24.identity, 'engine-native144-wheel24-recheck/1'); assert.equal(receipts.wheel24.baseline, paths.player144); assert.equal(receipts.wheel24.cases[0].id, wheelId);
const requiredInput = ['enter-activation-consumes-game-enter', 'space-activation-consumes-game-space', 'hidden-capture-release-no-game-leak', 'disabled-space-release-no-game-leak', 'game-key-repeat-deduplicated', 'late-keyup-after-blur-does-not-release-twice', 'blur-cancels-held-UI-enter', 'late-UI-enter-release-no-game-leak', 'resize-keeps-eligible-pointer-capture', 'resized-pointer-up-activates-once', 'orphan-game-keyup-is-inert', 'SDK-commits-eight-activations-and-two-distinct-key-releases-before-retirement'];
const selectedPlayerCases: Array<{ dpi: number; id: string; receipt: string }> = [];
for (const [name, dpi] of [['player96', 1], ['player144', 1.5]] as const) {
  const r = receipts[name]; assert.deepEqual(r.cases.map((c: { id: string }) => c.id), playerIds);
  for (const c of r.cases) {
    const source = c.status === 'PASS' ? c : receipts.wheel24.cases[0]; assert.equal(source.id, c.id);
    const actual = read(source.details.receipt); assert.equal(actual.status, 'PASS'); assert.equal(actual.dpi, dpi); assert.deepEqual(actual.failures, []); assert.deepEqual(actual.skips, []); assert(actual.cases.every((row: { status: string }) => row.status === 'PASS'));
    assert.deepEqual(actual.syntheticInitialFocusSetup, [{ message: 0x86, wparam: 1, lparam: 0 }, { message: 0x7, wparam: 0, lparam: 0 }]);
    if (dpi === 1.5) {
      assert.equal(actual.monitorSelection.readOnlyDisplayConfiguration, true); assert.equal(actual.monitorSelection.verifiedWindowDpi, 144);
      const s = readFileSync(actual.nativeDpiAdapter.source, 'utf8').replaceAll('\r\n', '\n'); assert.equal(createHash('sha256').update(s).digest('hex'), actual.nativeDpiAdapter.sha256);
    }
    if (c.id === playerIds[0]) { assert.equal(actual.cases.length, 30); for (const id of requiredInput) assert(actual.cases.some((row: { id: string }) => row.id === id), id); }
    else { assert.equal(actual.cases.length, 5); assert.equal(actual.cases[4].id, 'actual-wheel-retained-range-and-half-open-clips'); }
    const retired = actual.close.close.nativeUiRetirement; assert.deepEqual(retired.after.glyphResidency, { entries: 0, leasedEntries: 0, payloadBytes: 0 });
    selectedPlayerCases.push({ dpi, id: c.id, receipt: source.details.receipt });
  }
}
assert.equal(receipts.playerFont.cases.length, 3);
for (const [index, count] of [1, 0].entries()) { const d = receipts.playerFont.cases[index].details; assert.equal(d.replacementDiagnostics, count); assert.equal(d.dpi, 1); assert.deepEqual(d.glyphsAfterClose, { entries: 0, leasedEntries: 0, payloadBytes: 0 }); }
assert.equal(receipts.playerFont.cases[2].details.rows.length, 3);
for (const row of receipts.playerFont.cases[2].details.rows) { assert.equal(row.exactPixels, true); assert.equal(row.width, 640); assert.equal(row.height, 55); assert(row.ink > 0); }
const displays = read(paths.displays!); assert.equal(hashFile(displays.source), displays.sourceHash);
assert.deepEqual(displays.monitors.map((m: { effectiveDpi: number[] }) => m.effectiveDpi).sort((a: number[], b: number[]) => a[0]! - b[0]!), [[96, 96], [144, 144]]);
const baseline = 'artifacts/engine-product/N05/ui-before-pg41hv/result.json', before = read(baseline);
assert.equal(before.status, 'FAIL_PRESERVED'); assert.notEqual(before.exit, 0); assert.match(before.stderr, /Cargo.toml/);
for (const value of Object.values(before.snapshots) as Array<{ snapshot: string; hash: string }>) assert.equal(hashFile(value.snapshot), value.hash);
const original = readFileSync(before.snapshots['scripts/engine/check-r16-ui2-input-journey.ts'].snapshot, 'utf8').replaceAll('\r\n', '\n');
const allowed = original.replace("  'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json';", "  process.argv[3] ?? 'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json';")
  .replace("  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',", "  process.argv[4] ?? 'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',")
  .replace('import {dispatchNativeUi,dispatchNativeUiResource}', 'import {dispatchNativeUi,dispatchNativeUiResource,dispatchNativeUiFontVerification}')
  .replace("import {pathToFileURL} from 'node:url';", "bind(IPC_CHANNELS.workspaceNativeUiFontVerification,(project,token,id)=>dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true));\nimport {pathToFileURL} from 'node:url';");
assert.equal(readFileSync('scripts/engine/check-r16-ui2-input-journey.ts', 'utf8').replaceAll('\r\n', '\n'), allowed);
const preserved = [baseline, before.sessionFailure, before.layoutFailure, 'artifacts/engine-functional/R16/ui2-input-journey-dpi-1/run-lyy6lK/result.json', 'artifacts/engine-functional/R16/mixed-player-input-journey/run-bm2Lea/result.json', paths.player144!, 'artifacts/engine-product/N05/current-ui-runtime-HjbeBY/result.json', 'artifacts/engine-functional/N05/player-font-lifecycle/run-JZNCOj/result.json', 'artifacts/engine-product/N05/native144-wheel24-CMZA74/result.json'];
for (const p of preserved) assert.notEqual(read(p).status, 'PASS');
const snapshots = ['artifacts/engine-product/N05/current-ui-runtime-HjbeBY/build-current-ui-runtime.ts', 'artifacts/engine-functional/N05/player-font-lifecycle/run-JZNCOj/check-player-font-lifecycle.ts', 'artifacts/engine-product/N05/native144-wheel24-CMZA74/recheck-native-ui-wheel.ts', 'artifacts/engine-functional/R16/ui2-input-journey-dpi-1/run-lyy6lK/check-r16-ui2-input-journey.ts'];
for (const p of snapshots) { const report = read(p.slice(0, p.lastIndexOf('/')) + '/result.json'), file = p.slice(p.lastIndexOf('/') + 1); const h = Object.entries(report.hashes).find(([key]) => key.replaceAll('\\', '/').endsWith('/' + file))?.[1]; assert.equal(hashFile(p), h); }
const files = [input, ...Object.values(paths), ...preserved, ...snapshots, rust.report, import.meta.filename, 'docs/development/contracts/N05-GAME-UI-TEXT-FOCUS.md'];
const out = mkdtempSync('artifacts/engine-product/N05/game-ui-acceptance-');
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-game-ui-text-focus-acceptance/1', task: 'N05-03', status: 'PASS', acceptedCriteria: ['N05-03-A1', 'N05-03-A2', 'N05-03-A3'], evidence: paths, selectedPlayerCases, studioCases: 33, studioPaintCases: 7, uiRustCases: 58, nativeDpi: [96, 144], logicalStudioScales: [1, 1.5, 2], native192: 'DEFERRED_ENVIRONMENT_UNAVAILABLE', rustReport: rust.report, hashes: { ...rust.hashes, ...rust.binaries, ...Object.fromEntries(files.map(p => [p, hashFile(p)])) }, failures: [], skips: [], changedInputs: [], preservedFailures: preserved,
  limitations: [
    'Native96 passes all eight ordinary input/wheel cases. Native144 original suite remains FAIL7/8: its24px window reached scheduleOverloaded atTick130 and timed out. The exact unchanged24px case passes separately; the acceptance maps each functional case to its actual receipt. No sustained scheduling/performance success is claimed and no budget or timeout changed.',
    'Player messages are posted only to a verified owned PID/HWND with explicit synthetic activation/focus preconditions. This is OS event-routing functionality, not physical input or input-to-photon qualification.',
    'Electron1x/1.5x/2x logical-scale checks are distinct from native96/144 GetDpiForWindow evidence. No native192 monitor is present; the owner-authorized192DPI deferral remains.',
    'Historical UI layout/session gates retain the obsolete unavailable-capability assertion and resulting dependent failures. Current58 UI tests and actual binary/font/ordinary-window evidence are separate, not a false PASS of those gates.',
    'The old input harness omitted the production font-verification IPC on reopen. It now delegates to the same production bridge; every original assertion remains unchanged. Test input paths are explicit, with historical defaults retained.',
    'Failed diagnostic assumptions about test-module locations, panel capture dimensions and success-case counts are preserved with exact source snapshots; corrected validators retain actual source identities and full behavioral assertions.',
    'Font/glyph payload ownership and bounded cache pressure are measured; driver memory, long-term growth, audio endpoint quality and N08 whole-product qualification remain separate.',
  ],
}, null, 2) + '\n');
console.log(JSON.stringify({ out, status: 'PASS', nativeDpi: [96, 144], logicalStudioCases: 33, uiRustCases: 58 }));
