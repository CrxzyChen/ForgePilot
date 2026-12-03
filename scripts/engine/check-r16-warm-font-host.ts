import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, appendFileSync, truncateSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { verifyNativeUiFontSourceV2 } from '../../studio/compiler/native-ui-font-verification-v2.ts';
import { dispatchNativeUiFontVerification } from '../../studio/electron/native-ui-command-bridge.ts';
import { trustedCommandHandler } from '../../studio/electron/command-handler.ts';
import { NATIVE_UI_FONT_V2 as font } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../studio/contracts/native-ui-view-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-warm-font-host';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const source = 'third-party/ai-game-sans-sc/AIGameSansSC.ttf';
const file = join(out, 'font.ttf');
copyFileSync(source, file);
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: file };
const view: NativeUiViewSummaryV2 = { version: 'native-ui-view/2', token: 'ui:current',
  source: { source: 'ui/current.json', sha256: '0'.repeat(64), bytes: 1 }, nodes: [], font, images: [], observeWork: false };
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const observations: unknown[] = [];
const observed = async <T>(run: () => Promise<T>) => {
  const open = fs.open;
  let opens = 0, closes = 0, count = 0, maximumBuffer = 0, maximumRead = 0;
  fs.open = async (...args) => {
    const handle = await open(...args); opens++;
    return new Proxy(handle, { get(target, key) {
      if (key === 'read') return async (...values: unknown[]) => {
        const bytes = values[0]; assert(bytes instanceof Uint8Array);
        maximumBuffer = Math.max(maximumBuffer, bytes.byteLength);
        maximumRead = Math.max(maximumRead, Number(values[2])); count++;
        return Reflect.apply(Reflect.get(target, 'read'), target, values);
      };
      if (key === 'close') return async () => { try { return await target.close(); } finally { closes++; } };
      const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
    } });
  };
  syncBuiltinESMExports();
  try { return await run(); }
  finally {
    fs.open = open; syncBuiltinESMExports();
    observations.push({ opens, closes, reads: count, maximumBuffer, maximumRead });
    assert.equal(opens, closes, 'LEAKED_FONT_HANDLE');
    assert(maximumBuffer <= 65536 && maximumRead <= 65536);
  }
};
await runEngineGate('R16', 'r16-warm-font-verification/1', 'warm-font-host', 'REAL_FILE_STREAM_VERIFICATION_AND_COMMAND_GUARDS_NOT_STUDIO_RSS', [
  { id: 'all-font-bytes-verified-with-bounded-scratch-and-no-payload', async run() {
    let checks = 0;
    const proof = await observed(() => verifyNativeUiFontSourceV2(view, font.id, backend, () => { checks++; }));
    assert.deepEqual(proof, { version: 'native-ui-font-verification/1', token: view.token, kind: 'font', metadata: font, mime: 'font/ttf' });
    assert(checks > 500); assert(!('bytes' in proof));
    const observation = observations.at(-1) as { reads: number; maximumBuffer: number };
    assert.equal(observation.reads, Math.ceil(font.bytes / 65536) + 1);
    assert.equal(observation.maximumBuffer, 65536);
    return { proof, checks, observation };
  } },
  ...['tamper', 'size', 'missing', 'grow-after-stat', 'shrink-after-stat', 'cancel-during-read', 'wrong-id', 'wrong-profile'].map(mode => ({
    id: 'warm-font-rejects-' + mode,
    async run() {
      let checks = 0;
      try {
        if (mode === 'tamper') { const bytes = readFileSync(file); bytes[200] = bytes[200]! ^ 1; writeFileSync(file, bytes); }
        if (mode === 'size') appendFileSync(file, new Uint8Array([0]));
        const current = () => {
          checks++;
          if (checks === 4 && mode === 'grow-after-stat') appendFileSync(file, new Uint8Array([0]));
          if (checks === 4 && mode === 'shrink-after-stat') truncateSync(file, font.bytes - 1);
          if (checks === 5 && mode === 'cancel-during-read') throw Error('NATIVE_UI_SESSION_STALE');
        };
        const expected = mode === 'missing' ? /ENOENT/ : mode === 'cancel-during-read' ? /NATIVE_UI_SESSION_STALE/ :
          ['wrong-id', 'wrong-profile'].includes(mode) ? /Expected the admitted engine font/ : /Presentation resource (?:bytes|size) changed/;
        await observed(() => assert.rejects(verifyNativeUiFontSourceV2(
          mode === 'wrong-profile' ? { ...view, font: { ...font, weight: 500 } as unknown as typeof font } : view,
          mode === 'wrong-id' ? 'image:other' : font.id,
          mode === 'missing' ? { ...backend, uiFontPath: file + '.missing' } : backend, current), expected));
        return { mode, checks, observation: observations.at(-1) };
      } finally { copyFileSync(source, file); assert.equal(hashFile(file), font.sha256); }
    },
  })),
  { id: 'trusted-frame-project-token-and-late-project-change-guards', async run() {
    let calls = 0, current = true;
    const owner = { async nativeUiFontVerification(token: string, id: string) {
      calls++; assert.equal(token, view.token); return verifyNativeUiFontSourceV2(view, id, backend, () => {});
    } };
    const invoke = (project: unknown, token: unknown, id: unknown) => dispatchNativeUiFontVerification(owner, out, project, token, id, () => current);
    const handler = trustedCommandHandler('file:///trusted.html', invoke);
    const event = (url: string) => ({ senderFrame: { url } }) as Parameters<typeof handler>[0];
    assert.throws(() => handler(event('file:///other.html'), out, view.token, font.id), /受信任/);
    assert.equal(calls, 0);
    await assert.rejects(invoke(out + '-other', view.token, font.id), /项目已切换/);
    await assert.rejects(invoke(out, {}, font.id), /Expected a UI session/);
    assert.equal(calls, 0);
    const success = await handler(event('file:///trusted.html'), out, view.token, font.id);
    assert(success.ok); assert.equal(calls, 1);
    const pending = invoke(out, view.token, font.id); current = false;
    await assert.rejects(pending, /项目已切换/);
    return { calls, rejectedForeignFrame: true, rejectedWrongProjectAndTokenShape: true, rejectedLateProjectChange: true };
  } },
], [process.argv[1]!, source, 'docs/testing/R16-WARM-FONT-VERIFICATION.json', ...Object.keys(deps.metafile!.inputs)],
() => { const p = join(out, 'io-observations.json'); writeFileSync(p, JSON.stringify(observations, null, 2)); return [file, p]; });
