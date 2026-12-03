import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const journeyPath = process.argv[2]!;
assert(journeyPath, 'Pass the current DPI200 input journey receipt');
type Journey = { status: string; hashes: Record<string, string>; artifactHashes: Record<string, string>; cases: { status: string; details: { receipt: string } }[] };
const journey = readJson<Journey>(journeyPath);
assert.equal(journey.status, 'PASS');
assert.equal(journey.cases.length, 8);
assert(journey.cases.every(c => c.status === 'PASS'));
for (const [path, hash] of Object.entries({ ...journey.hashes, ...journey.artifactHashes })) assert.equal(hashFile(path), hash, path);
const originalPackage = Object.keys(journey.hashes).find(p => p.replaceAll('\\', '/').endsWith('/input.player.json'))!;
assert(originalPackage);
const originalRoot = resolve(originalPackage, '..');
const base = 'artifacts/engine-functional/r16-font-profile-player-window';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const binary = resolve('target/release/ai-game-player.exe');
const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
const results: Record<string, string> = {};
const inputs = [process.argv[1]!, journeyPath, ...Object.keys(journey.hashes), 'scripts/engine/check-r16-mixed-player-dpi200-input-window.py', 'scripts/engine/check-r16-mixed-player-input-window.py'];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
inputs.push(...Object.keys(deps.metafile!.inputs));
const files = () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
type WindowResult = { status: string; dpi: number; failures: unknown[]; skips: unknown[]; close: { close: { nativeUiRetirement: { before: { retained: { id: string; text: string }[]; diagnostics: { code: string; node: string; codepoint: number }[] }; after: { glyphResidency: { entries: number; leasedEntries: number; payloadBytes: number } } } } } };
await runEngineGate('R16', 'r16-font-profile/2', 'font-profile-player-window-dpi200', 'ACTUAL_RELEASE_DPI200_REPLACEMENT_PIXELS_NOT_PERFORMANCE_OR_FULL_ROUND', [
  ...(['missing', 'explicit'] as const).map(mode => ({
    id: `ordinary-release-actual-dpi200-${mode}-glyph-source-and-retirement`,
    run() {
      const directory = join(out, mode), root = join(directory, 'project'), capture = join(directory, 'capture');
      mkdirSync(directory); mkdirSync(capture);
      cpSync(originalRoot, root, { recursive: true });
      const path = join(root, 'ui/main.ui.json');
      const doc = JSON.parse(readFileSync(path, 'utf8')) as { font: { missingGlyph: string }; nodes: { id: string; text: string }[] };
      const title = doc.nodes.find(n => n.id === 'title')!;
      title.text = mode === 'missing' ? '中文\u{10ffff}\u{10ffff}' : '中文\ufffd\ufffd';
      const text = title.text;
      writeFileSync(path, JSON.stringify(doc));
      const manifest = readJson<{ scene: string }>(join(root, 'scripts/runtime.json'));
      // The unchanged owned-window helper selects this exact application title.
      const compiled = prepare(root, { id: 'fixture:font-profile', name: 'R16 Player UI Input', version: '2' }, manifest.scene, 'functional-r16-font-profile');
      const packagePath = join(root, 'font.player.json');
      writeFileSync(packagePath, JSON.stringify(compiled.payload));
      const args = ['-X', 'utf8', resolve('scripts/engine/check-r16-mixed-player-dpi200-input-window.py'), binary, packagePath, capture, '0'];
      const child = spawnSync('python', args, { encoding: 'utf8', windowsHide: true, timeout: 90000 });
      writeFileSync(join(directory, 'command.json'), JSON.stringify({ command: ['python', ...args], exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
      assert.equal(child.status, 0, child.stdout + child.stderr);
      const report = readJson<WindowResult>(join(capture, 'result.json'));
      assert.equal(report.status, 'PASS'); assert.equal(report.dpi, 2);
      assert.deepEqual(report.failures, []); assert.deepEqual(report.skips, []);
      const retired = report.close.close.nativeUiRetirement;
      assert.equal(retired.before.retained.find(n => n.id === 'title')!.text, text);
      const diagnostics = retired.before.diagnostics.filter(d => d.code === 'UI_GLYPH_REPLACEMENT');
      assert.equal(diagnostics.length, mode === 'missing' ? 1 : 0);
      if (mode === 'missing') {
        assert.equal(diagnostics[0]!.node, 'title'); assert.equal(diagnostics[0]!.codepoint, 0x10ffff);
        // Explicit rejection remains enforced by the ordinary compiler.
        doc.font.missingGlyph = 'reject'; writeFileSync(path, JSON.stringify(doc));
        assert.throws(() => prepare(root, { id: 'fixture:font-profile-reject', name: 'R16 Reject', version: '2' }, manifest.scene, 'functional-r16-font-profile-reject'), { code: 'NATIVE_UI_GLYPH_UNAVAILABLE' });
        doc.font.missingGlyph = 'replacement'; writeFileSync(path, JSON.stringify(doc));
      }
      assert.deepEqual(retired.after.glyphResidency, { entries: 0, leasedEntries: 0, payloadBytes: 0 });
      results[mode] = capture;
      return { receipt: join(capture, 'result.json'), originalText: text, replacementDiagnostics: diagnostics.length, dpi: 2, closedGlyphResidency: retired.after.glyphResidency };
    },
  })),
  {
    id: 'actual-composed-title-pixels-exactly-equal-explicit-real-replacement',
    run() {
      assert(results.missing && results.explicit);
      const script = join(out, 'compare.py');
      writeFileSync(script, `from PIL import Image\nfrom pathlib import Path\nimport json,sys,hashlib\nrows=[]\nfor name in ['initial','scrolled','scrolled-hit']:\n a=Image.open(Path(sys.argv[1])/(name+'.png')).convert('RGB').crop((0,0,1280,110))\n b=Image.open(Path(sys.argv[2])/(name+'.png')).convert('RGB').crop((0,0,1280,110))\n assert a.size==b.size==(1280,110)\n assert a.tobytes()==b.tobytes(),name\n ink=sum(1 for r,g,b in a.getdata() if r>200 and g>200 and b>200)\n assert ink>0\n rows.append(dict(name=name,ink=ink,pixelSha256=hashlib.sha256(a.tobytes()).hexdigest()))\nprint(json.dumps(rows))\n`);
      const child = spawnSync('python', ['-X', 'utf8', script, results.missing, results.explicit], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
      writeFileSync(join(out, 'pixel-comparison.json'), JSON.stringify({ exit: child.status, stdout: child.stdout, stderr: child.stderr }, null, 2));
      assert.equal(child.status, 0, child.stderr);
      return JSON.parse(child.stdout) as unknown;
    },
  },
], inputs, files);
