import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const journeyPath = process.argv[2]!;
assert(journeyPath, 'Pass the current actual200 input journey receipt');
const journey = readJson<any>(journeyPath);
assert.equal(journey.status, 'PASS');
assert.equal(journey.cases.length, 8);
assert(journey.cases.every((c: any) => c.status === 'PASS'));
assert.deepEqual(journey.failures, []);
assert.deepEqual(journey.skips, []);
assert.deepEqual(journey.changedInputs, []);
for (const [path, hash] of Object.entries({ ...journey.hashes, ...journey.artifactHashes })) {
  assert.equal(hashFile(path), hash, path);
}
const originalPackage = Object.keys(journey.hashes).find(p => p.replaceAll('\\', '/').endsWith('/input.player.json'))!;
assert(originalPackage);
const originalRoot = resolve(originalPackage, '..');
const base = resolve('artifacts/engine-functional/r16-font-face-player-window');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/release/ai-game-player.exe');
const helper = resolve('scripts/engine/check-r16-mixed-player-dpi200-input-window.py');
const prepare = createNativePlayerPackagePreparer({ imageInspectorExecutable: binary, uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
const captures: Record<string, string> = {};
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const inputs = [process.argv[1]!, journeyPath, ...Object.keys(journey.hashes), ...Object.keys(deps.metafile!.inputs), helper,
  'docs/testing/R16-PLAYER-FONT-FACE-WINDOW.json', 'docs/testing/R16-PLAYER-FOCUS-PRECONDITION.json'];
await runEngineGate('R16', 'r16-player-font-face-window/1', 'font-face-player-window-dpi200',
  'ORDINARY_RELEASE_ACTUAL200_MISSING_FACE_FALLBACK_NOT_FULL_ACCEPTANCE', [
    ...(['missing', 'explicit'] as const).map(mode => ({
      id: `ordinary-release-actual200-${mode}-face-policy-and-retirement`,
      run() {
        const directory = join(out, mode), root = join(directory, 'project'), capture = join(directory, 'capture');
        mkdirSync(directory); mkdirSync(capture);
        cpSync(originalRoot, root, { recursive: true });
        const path = join(root, 'ui/main.ui.json');
        const doc = JSON.parse(readFileSync(path, 'utf8'));
        const originalFace = doc.font.face;
        const title = doc.nodes.find((n: any) => n.id === 'title').text;
        const manifest = readJson<{ scene: string }>(join(root, 'scripts/runtime.json'));
        const compile = () => prepare(root, { id: 'fixture:font-face', name: 'R16 Player UI Input', version: '1' }, manifest.scene, 'functional-r16-font-face');
        if (mode === 'missing') {
          doc.font.face = 'font:unknown'; doc.font.missingFace = 'reject';
          writeFileSync(path, JSON.stringify(doc));
          assert.throws(compile, { code: 'NATIVE_UI_FONT_UNAVAILABLE' });
          doc.font.missingFace = 'bundled-default';
        } else {
          doc.font.missingFace = 'reject';
        }
        writeFileSync(path, JSON.stringify(doc));
        const compiled = compile();
        const packagePath = join(root, 'font-face.player.json');
        writeFileSync(packagePath, JSON.stringify(compiled.payload));
        const args = ['-X', 'utf8', helper, binary, packagePath, capture, '0'];
        const child = spawnSync('python', args, { encoding: 'utf8', windowsHide: true, timeout: 90000 });
        writeFileSync(join(directory, 'command.json'), JSON.stringify({ command: ['python', ...args], exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
        assert(!child.error, child.error?.message);
        assert.equal(child.status, 0, child.stdout + child.stderr);
        const report = readJson<any>(join(capture, 'result.json'));
        assert.equal(report.status, 'PASS'); assert.equal(report.dpi, 2);
        assert(report.cases.every((c: any) => c.status === 'PASS'));
        assert.deepEqual(report.failures, []); assert.deepEqual(report.skips, []);
        const retired = report.close.close.nativeUiRetirement;
        assert.equal(retired.before.retained.find((n: any) => n.id === 'title').text, title);
        assert.deepEqual(retired.before.diagnostics, mode === 'missing' ? [{ code: 'UI_FONT_FALLBACK', document: 'ui:main', node: null, codepoint: null }] : []);
        assert(retired.after.closed); assert.deepEqual(retired.after.glyphResidency, { entries: 0, leasedEntries: 0, payloadBytes: 0 });
        captures[mode] = capture;
        return { receipt: join(capture, 'result.json'), requestedFace: doc.font.face, explicitBundledFace: originalFace,
          missingFace: doc.font.missingFace, rejectCode: mode === 'missing' ? 'NATIVE_UI_FONT_UNAVAILABLE' : null,
          originalTitle: title, diagnostics: retired.before.diagnostics, dpi: 2 };
      },
    })),
    {
      id: 'missing-face-three-complete-panels-equal-explicit-bundled-face',
      run() {
        assert(captures.missing && captures.explicit);
        const script = join(out, 'compare.py');
        writeFileSync(script, `from PIL import Image\nfrom pathlib import Path\nimport json,sys,hashlib\nrows=[]\nfor name in ['initial','scrolled','scrolled-hit']:\n a=Image.open(Path(sys.argv[1])/(name+'.png')).convert('RGB')\n b=Image.open(Path(sys.argv[2])/(name+'.png')).convert('RGB')\n assert a.size==b.size==(1280,1160)\n assert a.tobytes()==b.tobytes(),name\n ink=sum(1 for r,g,b in a.crop((0,0,1280,110)).getdata() if r>200 and g>200 and b>200)\n assert ink>0\n rows.append(dict(name=name,ink=ink,pixelSha256=hashlib.sha256(a.tobytes()).hexdigest()))\nprint(json.dumps(rows))\n`);
        const child = spawnSync('python', ['-X', 'utf8', script, captures.missing, captures.explicit], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
        writeFileSync(join(out, 'pixel-comparison.json'), JSON.stringify({ exit: child.status, stdout: child.stdout, stderr: child.stderr }, null, 2));
        assert.equal(child.status, 0, child.stderr);
        return JSON.parse(child.stdout);
      },
    },
  ], inputs, () => readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name)));
