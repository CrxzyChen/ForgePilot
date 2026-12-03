import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { commandError } from '../../studio/commands/command-result.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { AnimationSourceError } from '../../studio/contracts/animation-source.ts';
import { ModelDocumentError } from '../../studio/contracts/model-error.ts';
import { mcpErrorResult } from '../../studio/server/mcp-error-result.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

const limit = 1048576;
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
const original = (e: unknown) => ({ ok: false, ...commandError(e) });
const details = (e: unknown) => mcpErrorResult(e).details as Record<string, unknown>;
const base = resolve('artifacts/engine-functional/r17-mcp-error-boundary'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [];
const cases: EngineCase[] = [{ id: 'ordinary-domain-error-parity', run() {
  const errors = [new ProjectError('PROJECT_INVALID', 'Invalid field.', { path: 'scene.objects[0]' }), new ModelDocumentError('MODEL_INVALID', '/mesh', 'Bad mesh.'), new AnimationSourceError([{ code: 'ANIMATION_INVALID', path: '/clip', message: 'Bad clip.' }]), new Error('Generic error.'), 'Thrown text'];
  for (const error of errors) assert.deepEqual(mcpErrorResult(error), original(error));
  return { domainFamilies: 3, fallbackForms: 2, exactParity: true };
} }];
for (const field of ['message', 'details'] as const) cases.push({ id: field + '-exact-and-plus-one', run() {
  const make = (value: string) => field === 'message' ? new ProjectError('INVALID', value) : new ProjectError('INVALID', 'Short error.', { text: value });
  for (const prefix of ['', '中文😀"\\\n\u0000\ud800']) {
    const text = prefix + 'x'.repeat(limit - bytes(original(make(prefix))));
    const exact = make(text); assert.equal(bytes(original(exact)), limit);
    assert.equal(JSON.stringify(mcpErrorResult(exact)), JSON.stringify(original(exact)));
    const over = make(text + 'x'); assert.equal(bytes(original(over)), limit + 1);
    const reply = mcpErrorResult(over); assert(bytes(reply) <= limit); assert.equal(reply.ok, false); assert.equal(reply.code, 'INVALID');
    assert.equal(details(over).diagnosticsStatus, 'OMITTED_OVER_BUDGET');
    if (field === 'message') assert.equal(details(over).messageStatus, 'OMITTED_OVER_BUDGET');
    else { assert.equal(reply.message, over.message); assert.equal(details(over).messageStatus, undefined); }
    assert.equal(bytes(original(over)), limit + 1);
  }
  return { encodings: 2, exactBytes: limit, oneByteOver: limit + 1, sourceEvidenceUnchanged: true };
} });
cases.push({ id: 'aggregate-domain-details', run() {
  const animation = new AnimationSourceError(Array.from({ length: 4096 }, (_, i) => ({ code: 'ANIMATION_INVALID', path: '/clips/' + i, message: 'x'.repeat(256) })));
  const model = new ModelDocumentError('MODEL_INVALID', 'x'.repeat(limit), 'Short error.');
  for (const error of [animation, model]) { assert(bytes(original(error)) > limit); const reply = mcpErrorResult(error); assert(bytes(reply) <= limit); assert.equal(reply.code, commandError(error).code); assert.equal(details(error).diagnosticsStatus, 'OMITTED_OVER_BUDGET'); }
  assert.equal(mcpErrorResult(model).message, model.message);
  return { domainFamilies: 2, originalCodesPreserved: true };
} });
cases.push({ id: 'invalid-details-and-code-fallback', run() {
  const cycle: Record<string, unknown> = {}; cycle.self = cycle;
  for (const value of [cycle, new Date(), BigInt(1)]) {
    const error = new ProjectError('INVALID', 'Short error.', value); const reply = mcpErrorResult(error);
    assert.equal(reply.code, 'INVALID'); assert.equal(reply.message, error.message); assert.equal(details(error).diagnosticsStatus, 'OMITTED_INVALID'); assert(bytes(reply) <= limit);
  }
  const error = new ProjectError('x'.repeat(limit), 'x'.repeat(limit), { text: 'x'.repeat(limit) });
  const reply = mcpErrorResult(error); assert.equal(reply.ok, false); assert.equal(reply.code, 'COMMAND_EXECUTION_FAILED'); assert.equal(details(error).originalCodeStatus, 'OMITTED_OVER_BUDGET'); assert(bytes(reply) <= limit);
  return { invalidForms: 3, fixedFallbackBounded: true };
} });

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const testPath = 'tests/boundary.test.json'; mkdirSync(join(root, 'tests'), { recursive: true });
writeFileSync(join(root, testPath), JSON.stringify({ version: 'native-project-test/1', seed: 1701, ticks: 1, assertions: [{ id: 'assert:root', tick: 1, target: { objectId: 'fixture:root' }, operator: 'exists' }] }));
const player = resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe'), font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
cases.push({ id: 'actual-mcp-exact-and-plus-one', async run() {
  const scene = join(root, 'scenes/main.game.json'), originalScene = readFileSync(scene), replies = [];
  const client = nativeMcpClient(root, undefined, process.execPath, { command: process.execPath, args: [resolve('studio/server/engine-mcp-server.ts'), '--project', root], env: { AIGAME_STUDIO_GAME_RUNTIME: player, AIGAME_STUDIO_UI_FONT: font } });
  try {
    await client.call('project.get_info', {});
    for (const prefix of ['', '中文😀"\\\n\u0000\ud800']) for (const delta of [0, 1]) {
      const make = (text: string) => new ProjectError('NATIVE_PROJECT_FIELD_UNKNOWN', text);
      const message = prefix + 'x'.repeat(limit - bytes(original(make(prefix))) + delta);
      writeFileSync(scene, JSON.stringify({ ...JSON.parse(originalScene.toString('utf8')), [message]: true }));
      const sceneHash = hashFile(scene), source = join(out, `scene-${replies.length}.json`); writeFileSync(source, readFileSync(scene)); artifacts.push(source);
      const reply = await client.call<{ code: string; details?: Record<string, unknown> }>('test.run', { path: testPath }, true);
      assert.equal(hashFile(scene), sceneHash); assert.equal(reply.code, 'NATIVE_PROJECT_FIELD_UNKNOWN'); assert(bytes(reply) <= limit);
      if (!delta) assert.deepEqual(reply, JSON.parse(JSON.stringify(original(make(message)))));
      else assert.equal(reply.details?.messageStatus, 'OMITTED_OVER_BUDGET');
      replies.push({ delta, originalBytes: bytes(original(make(message))), replyBytes: bytes(reply), reply });
    }
    const path = join(out, 'actual-replies.json'); writeFileSync(path, JSON.stringify(replies)); artifacts.push(path);
    return { entries: 4, exactBytes: limit, oneByteOver: limit + 1, actualMcp: true, sourceWrites: 0 };
  } finally { writeFileSync(scene, originalScene); await client.close(); }
} });
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-error-boundary', 'ERROR_FAMILY_AND_ACTUAL_STDIO_BOUNDARIES', cases, [process.argv[1]!, 'docs/design/R17-MCP-ERROR-RETURN-CONTRACT-v1.json', fixturePath, player, font, 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(root, p)), join(root, testPath)], () => artifacts);
