import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { loadNativeUiFontV2 } from '../../studio/compiler/native-ui-font-v2.ts';
import { prepareNativeUiResourceSourceV2 } from '../../studio/compiler/native-ui-resource-source-v2.ts';
import { resolveNativeUiTextV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { NativeUiHostV2 } from '../../studio/runtime-host/native-ui-host-v2.ts';
import type { NativeUiPublicationV2 } from '../../studio/contracts/native-ui-publication-v2.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { walk } from '../r10/architecture-inventory.ts';

const base = 'artifacts/engine-functional/r16-font-profile-v2';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
type Document = { font: { missingGlyph: string }; nodes: { id: string; kind: string; text: string }[] };
const fixture = createUiAudioTargetFixture(out, false);
const document = JSON.parse(readFileSync(join(fixture.root, 'ui/main.ui.json'), 'utf8')) as Document;
document.nodes = document.nodes.filter((n: { kind: string }) => n.kind !== 'image');
const fontPath = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const font = loadNativeUiFontV2(fontPath);
const request = { face: NATIVE_UI_FONT_V2.id, missingFace: 'reject', missingGlyph: 'replacement' } as const;
const uiBinary = resolve('target/debug/ui-runtime-v2.exe');
const uiInputs = [...['crates/ui','crates/ui-host','crates/servers/text','crates/engine-core'].flatMap(path => walk(path)), fontPath, 'third-party/noto-sans-sc/NotoSansSC.ttf', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', '.cargo/config.toml'];
const beforeBuild = Object.fromEntries(uiInputs.map(path => [path, hashFile(path)]));
const buildArgs = ['build', '--locked', '-p', 'ai-game-ui-host', '--bin', 'ui-runtime-v2'];
const built = spawnSync('cargo', buildArgs, { encoding: 'utf8', windowsHide: true, timeout: 180000 });
const buildReceipt = join(out, 'ui-build.json');
writeFileSync(buildReceipt, JSON.stringify({ command: ['cargo', ...buildArgs], exitCode: built.status, stdout: built.stdout, stderr: built.stderr, error: built.error?.message, inputs: beforeBuild }, null, 2));
assert.equal(built.status, 0);
for (const [path, hash] of Object.entries(beforeBuild)) assert.equal(hashFile(path), hash, path);
const probe = 'target/r16-font-coverage/debug/r16-font-coverage-probe.exe';
const probeReceiptPath = 'artifacts/engine-functional/r16-font-coverage/run-Wv6v7R/result.json';
const probeReceipt = readJson<{ hashes: Record<string, string> }>(probeReceiptPath);
const priorProbe = resolve('artifacts/engine-functional/r16-font-coverage/run-Wv6v7R/r16-font-coverage-probe.exe');
assert.equal(hashFile(probe), probeReceipt.hashes[priorProbe]);
assert.equal(hashFile('scripts/engine/r16-font-coverage-probe.rs'), hashFile('artifacts/engine-functional/r16-font-coverage/run-Wv6v7R/probe/src/main.rs'));
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const files = [...fixture.files, buildReceipt];
const raw = (name: string, value: unknown) => {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
const prepare = (doc: Document) => {
  const text = JSON.stringify(doc);
  return prepareNativeUiResourceSourceV2(text, createHash('sha256').update(text).digest('hex'), font, [], () => { throw Error('UNEXPECTED_IMAGE_READ'); }, 'NO_IMAGES_REQUIRED');
};
await runEngineGate('R16', 'r16-font-profile/2', 'font-profile-v2', 'FONT_ADMISSION_AND_REAL_UI_PROCESS_NOT_PHYSICAL_DPI_QUALIFICATION', [
  {
    id: 'both-parsers-full-scalar-parity-and-stale-font-rejection',
    run() {
      const output = join(out, 'player-coverage.json');
      const child = spawnSync(probe, [fontPath, output], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
      raw('probe-command', { command: [probe, fontPath, output], status: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr });
      assert.equal(child.status, 0);
      files.push(output);
      const coverage = readJson<{ regular400: boolean; replacementGlyph: number; supported: number[]; unicodeScalars: number }>(output);
      assert.equal(coverage.regular400, true);
      assert.equal(coverage.replacementGlyph, 31036);
      assert.equal(coverage.supported.length, 30891);
      const supported = new Set(coverage.supported);
      let checked = 0;
      for (let cp = 0; cp <= 0x10ffff; cp++) {
        if (cp >= 0xd800 && cp <= 0xdfff) continue;
        assert.equal(font.coverage.supports(cp), supported.has(cp), String(cp));
        checked++;
      }
      assert.equal(checked, 1112064);
      assert.equal(coverage.unicodeScalars, checked);
      assert.throws(() => loadNativeUiFontV2('third-party/noto-sans-sc/NotoSansSC.ttf'), { code: 'NATIVE_UI_FONT_CHANGED' });
      const manifest = readJson<{ sha256: string; bytes: number }>('third-party/ai-game-sans-sc/manifest.json');
      assert.equal(manifest.sha256, hashFile(fontPath));
      assert.equal(manifest.bytes, readFileSync(fontPath).length);
      return { checked, supported: supported.size, replacementGlyph: coverage.replacementGlyph, staleFont: 'REJECTED' };
    },
  },
  {
    id: 'derived-text-preserves-policy-and-diagnostic-capacity',
    run() {
      const source = '中文\r\nA\u{10ffff}\u{10fffe}\u{10ffff}';
      const result = resolveNativeUiTextV2(font.coverage, request, 'title', source);
      assert.equal(result.displayText, '中文\r\nA\ufffd\ufffd\ufffd');
      assert.deepEqual(result.diagnostics.map(d => d.codepoint), [0x10ffff, 0x10fffe]);
      assert.throws(() => resolveNativeUiTextV2(font.coverage, { ...request, missingGlyph: 'reject' }, 'title', source), { code: 'NATIVE_UI_GLYPH_UNAVAILABLE' });
      assert.throws(() => resolveNativeUiTextV2({ ...font.coverage, supports: cp => cp !== 0xfffd && font.coverage.supports(cp) }, request, 'title', source), { code: 'NATIVE_UI_REPLACEMENT_UNAVAILABLE' });
      const max = Array.from({ length: 256 }, (_, n) => String.fromCodePoint(0xf0000 + n)).join('');
      assert.equal(resolveNativeUiTextV2(font.coverage, request, 'title', max).diagnostics.length, 256);
      assert.throws(() => resolveNativeUiTextV2(font.coverage, request, 'title', max + '\u{f0100}'), { code: 'NATIVE_UI_DIAGNOSTIC_CAPACITY' });
      return result;
    },
  },
  {
    id: 'actual-studio-host-replacement-atomicity-and-original-text',
    async run() {
      const doc = structuredClone(document);
      const original = '中文\u{10ffff}\u{10ffff}\u{10fffe}';
      doc.nodes.find(n => n.id === 'title')!.text = original;
      const source = prepare(doc);
      assert.equal(source.texts.find(n => n.id === 'title')!.text, original);
      const frames: NativeUiPublicationV2[] = [];
      const host = await NativeUiHostV2.openWithResources({ executable: uiBinary, projectRoot: fixture.root, observeWork: true, publish(p) { frames.push(p); } }, source, [1280, 720]);
      try {
        assert.deepEqual(frames[0]!.diagnostics.map(d => d.codepoint), [0x10ffff, 0x10fffe]);
        assert.equal(frames[0]!.updates.find(n => n.id === 'title')!.text, original);
        await host.request({ op: 'patch', id: 'title', text: original });
        assert.equal(frames.at(-1)!.diagnostics.length, 0);
        const revision = host.summary.revision;
        const publications = frames.length;
        await assert.rejects(host.request({ op: 'patch_batch', patches: [{ id: 'title', text: '失败\u{10ffff}' }, { id: 'missing', enabled: true }] }), { code: 'NATIVE_UI_PATCH' });
        assert.equal(host.summary.revision, revision);
        assert.equal(frames.length, publications);
        await host.request({ op: 'snapshot' });
        assert.equal(frames.at(-1)!.updates.find(n => n.id === 'title')!.text, original);
        assert.equal(frames.at(-1)!.diagnostics.length, 0);
        await host.request({ op: 'patch', id: 'title', text: '恢复' });
        assert.equal(frames.at(-1)!.updates[0]!.text, '恢复');
        assert.equal(frames.at(-1)!.diagnostics.length, 0);
        for (const viewport of [[1200,720],[1280,720]] as [number,number][]) await host.request({ op: 'resize', viewport });
        assert(frames.slice(1).every(p => p.diagnostics.length === 0));
        const rejected = structuredClone(doc);
        rejected.font.missingGlyph = 'reject';
        assert.throws(() => prepare(rejected), { code: 'NATIVE_UI_GLYPH_UNAVAILABLE' });
        const rendererInput = raw('renderer-input', { frames, summary: { version: 'native-ui-view/2', token: frames[0]!.token, source: { source: 'ui:main', sha256: source.layout.sha256, bytes: source.layout.bytes }, nodes: source.layout.nodes, font: NATIVE_UI_FONT_V2, images: [], observeWork: true } });
        return { frames: raw('host-publications', frames), rendererInput, sourceTextPreserved: true, atomicRejection: true, fontPolicy: request };
      } finally {
        await host.dispose();
        assert(Object.values(host.residency).every(n => n === 0));
      }
    },
  },
], [...Object.keys(deps.metafile!.inputs), ...uiInputs, uiBinary, probeReceiptPath, probe, 'scripts/engine/r16-font-coverage-probe.rs', fontPath, 'third-party/ai-game-sans-sc/manifest.json', 'third-party/ai-game-sans-sc/original-OFL.txt', 'third-party/ai-game-sans-sc/donor-OFL.txt', 'docs/design/R16-FONT-PROFILE-2.json', 'package-lock.json'], () => files);
