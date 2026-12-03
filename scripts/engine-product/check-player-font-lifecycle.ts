import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';

const journeyPath = process.argv[2]!, journey = JSON.parse(readFileSync(journeyPath, 'utf8'));
assert.equal(journey.status, 'PASS'); assert.equal(journey.cases.length, 8); assert(journey.cases.every((c: { status: string }) => c.status === 'PASS'));
for (const [p, h] of Object.entries({ ...journey.hashes, ...journey.artifactHashes })) assert.equal(hashFile(p), h, p);
const sourcePackage = Object.keys(journey.hashes).find(p => p.replaceAll('\\', '/').endsWith('/input.player.json')); assert(sourcePackage);
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/player-font-'));
const binary = resolve('target/release/ai-game-player.exe');
const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
const graph = await build({ entryPoints: [import.meta.filename], write: false, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true, logLevel: 'silent' });
const results: Record<string, string> = {};
const helper = 'scripts/engine-product/check-owned-player-ui-input.py';
const inputs = [journeyPath, ...Object.keys(journey.hashes), ...Object.keys(graph.metafile!.inputs), binary, helper, 'scripts/engine/check-r16-mixed-player-input-window.py', 'docs/development/contracts/N05-GAME-UI-TEXT-FOCUS.md'];
await runEngineGate('N05', 'engine-game-ui-text-focus/1', 'player-font-lifecycle', 'ACTUAL_NATIVE96_PLAYER_CJK_REPLACEMENT_PIXELS_AND_RETIREMENT', [
  ...(['missing', 'explicit'] as const).map(mode => ({
    id: 'ordinary-player-native96-' + mode + '-glyph-text-diagnostics-and-retirement',
    run() {
      const directory = join(out, mode), root = join(directory, 'project'), capture = join(directory, 'capture'); mkdirSync(directory); mkdirSync(capture);
      cpSync(dirname(sourcePackage), root, { recursive: true });
      const path = join(root, 'ui/main.ui.json'), doc = JSON.parse(readFileSync(path, 'utf8')) as { font: { missingGlyph: string }; nodes: Array<{ id: string; text: string }> };
      const title = doc.nodes.find(n => n.id === 'title')!; assert(title);
      title.text = mode === 'missing' ? '中文\u{10ffff}\u{10ffff}' : '中文\ufffd\ufffd'; const text = title.text;
      writeFileSync(path, JSON.stringify(doc));
      const manifest = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
      const packagePath = join(root, 'font.player.json');
      writeFileSync(packagePath, JSON.stringify(prepare(root, { id: 'fixture:current-font', name: 'R16 Player UI Input', version: '1' }, manifest.scene, 'engine-product').payload));
      const args = ['-X', 'utf8', resolve(helper), binary, packagePath, capture, '0'];
      const child = spawnSync('python', args, { encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 });
      writeFileSync(join(directory, 'process.json'), JSON.stringify({ command: ['python', ...args], exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
      assert(!child.error, child.error?.message); assert.equal(child.status, 0, child.stdout + child.stderr);
      const receipt = join(capture, 'result.json'), report = JSON.parse(readFileSync(receipt, 'utf8'));
      assert.equal(report.status, 'PASS'); assert.equal(report.dpi, 1); assert.deepEqual(report.failures, []); assert.deepEqual(report.skips, []);
      const retired = report.close.close.nativeUiRetirement;
      assert.equal(retired.before.retained.find((n: { id: string }) => n.id === 'title').text, text);
      const diagnostics = retired.before.diagnostics.filter((d: { code: string }) => d.code === 'UI_GLYPH_REPLACEMENT');
      assert.equal(diagnostics.length, mode === 'missing' ? 1 : 0);
      if (mode === 'missing') {
        assert.equal(diagnostics[0].node, 'title'); assert.equal(diagnostics[0].codepoint, 0x10ffff);
        doc.font.missingGlyph = 'reject'; writeFileSync(path, JSON.stringify(doc));
        assert.throws(() => prepare(root, { id: 'fixture:reject', name: 'Reject', version: '1' }, manifest.scene, 'engine-product'), { code: 'NATIVE_UI_GLYPH_UNAVAILABLE' });
        doc.font.missingGlyph = 'replacement'; writeFileSync(path, JSON.stringify(doc));
      }
      assert.deepEqual(retired.after.glyphResidency, { entries: 0, leasedEntries: 0, payloadBytes: 0 });
      results[mode] = capture;
      return { receipt, text, dpi: report.dpi, replacementDiagnostics: diagnostics.length, glyphsAfterClose: retired.after.glyphResidency };
    },
  })),
  { id: 'actual-native96-composed-CJK-and-replacement-pixels-exactly-match-explicit-glyphs', run() {
    assert(results.missing && results.explicit);
    const rows = [];
    for (const name of ['initial', 'scrolled', 'scrolled-hit']) {
      const a = readRgbaCapture(join(results.missing, name + '.png')), b = readRgbaCapture(join(results.explicit, name + '.png'));
      // The owned-window helper captures the 640x580 logical UI panel, not the
      // entire client. At native96 DPI the title strip is 640x55 physical pixels.
      assert.equal(a.width, 640); assert.equal(b.width, 640); assert.equal(a.height, 580); assert.equal(b.height, 580);
      const pixels = a.pixels.subarray(0, 640 * 55 * 4); assert(pixels.equals(b.pixels.subarray(0, pixels.length)), name);
      let ink = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i]! > 200 && pixels[i + 1]! > 200 && pixels[i + 2]! > 200) ink++;
      assert(ink > 0); rows.push({ name, width: 640, height: 55, exactPixels: true, ink });
    }
    return { rows, nativeDpi: 96, physicalInput: 'NOT_RUN', performanceQualification: 'NOT_RUN' };
  } },
], inputs, () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)));
