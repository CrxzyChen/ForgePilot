import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-audio-control-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const executable = resolve('target/debug/game-runtime.exe');
const fixture = 'fixtures/engine/runtime/audio-control-source.json';
const source = JSON.parse(readFileSync(fixture, 'utf8'));
source.modules[0].code = `exports.run={onFixedUpdate(ctx){
  const voice='voice:a'; const control=(op)=>ctx.controlAudio({voice,control:op});
  if(ctx.tick===0||ctx.tick===11)control({op:'play',clip:'clip:tone',looping:true});
  if(ctx.tick===3)control({op:'pause'});
  if(ctx.tick===5)control({op:'resume'});
  if(ctx.tick===7)control({op:'volume',value:0.5});
  if(ctx.tick===10)control({op:'stop'});
  ctx.setState({audio:ctx.readAudio(voice),random:ctx.randomU32(),tick:ctx.tick});
}};`;
writeFileSync(join(output, 'program.json'), JSON.stringify(source, null, 2));
const files = [
  ...new Set([
    executable,
    ...nativeRuntimeEvidenceSources(),
    fixture,
    'scripts/check-r10-native-audio-control.ts',
    'docs/testing/R10-NATIVE-AUDIO-CONTROL-v1.json',
    join(output, 'program.json'),
  ]),
];
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const hashes = Object.fromEntries(files.map((file) => [file, hash(file)]));
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
type Identity = { session: string; revision: string; tick: number };
type Checkpoint = { tick: number; components: unknown[]; state: unknown };
const clients: NativeRuntimeClient[] = [];
const client = () => {
  const client = new NativeRuntimeClient({
    executable,
    projectRoot: process.cwd(),
  });
  clients.push(client);
  return client;
};
async function advance(
  client: NativeRuntimeClient,
  identity: Identity,
  from: number,
  to: number,
  batch: number,
  sequence: number,
) {
  for (let tick = from; tick < to;) {
    const count = Math.min(batch, to - tick);
    const result = await client.request<{
      failure: unknown;
      next_tick: number;
      ticks: unknown[];
      work: { module_compilations: number };
    }>({
      op: 'advance',
      request: {
        protocol: 'native-session/6',
        session: identity.session,
        revision: identity.revision,
        sequence: sequence++,
        expected_tick: tick,
        ticks: count,
        inputs: Array.from({ length: count }, () => []),
      },
    });
    assert.equal(result.failure, null);
    assert.equal(result.next_tick, tick + count);
    assert.equal(result.ticks.length, count);
    assert.equal(result.work.module_compilations, 1);
    tick += count;
  }
  return sequence;
}
async function checkpoint(client: NativeRuntimeClient, identity: Identity) {
  return client.request<Checkpoint>({
    op: 'checkpoint',
    session: identity.session,
    revision: identity.revision,
  });
}
function exited(pid: number | undefined) {
  assert(pid);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
}
const cases: unknown[] = [];
let reference: Checkpoint | undefined;
let failure: string | undefined;
try {
  for (let repetition = 1; repetition <= 3; repetition++)
    for (const batch of [1, 8]) {
      const writer = client();
      const identity = await writer.request<Identity>(source);
      const sequence = await advance(writer, identity, 0, 16, batch, 0);
      const saved = await checkpoint(writer, identity);
      assert.equal(saved.tick, 16);
      await advance(writer, identity, 16, 24, batch, sequence);
      const expected = await checkpoint(writer, identity);
      if (reference) assert.deepEqual(expected, reference);
      else reference = expected;
      const writerPid = writer.pid;
      await writer.dispose();
      exited(writerPid);
      const restored = client();
      const opened = await restored.request<Identity>({
        op: 'restore',
        audio: source.audio,
        input_actions: source.input_actions,
        project_revision: source.project_revision,
        registry: source.registry,
        modules: source.modules,
        systems: source.systems,
        checkpoint: saved,
      });
      assert.notEqual(restored.pid, writerPid);
      assert.notEqual(opened.session, identity.session);
      assert.equal(opened.revision, identity.revision);
      assert.equal(opened.tick, 16);
      assert.deepEqual(await checkpoint(restored, opened), saved);
      await advance(restored, opened, 16, 24, batch, 0);
      const actual = await checkpoint(restored, opened);
      assert.deepEqual(actual, expected);
      writeFileSync(
        join(output, `checkpoint-${repetition}-${batch}.json`),
        JSON.stringify(actual, null, 2),
      );
      const restoredPid = restored.pid;
      await restored.dispose();
      exited(restoredPid);
      cases.push({
        repetition,
        batch,
        writerPid,
        restoredPid,
        writerSession: identity.session,
        restoredSession: opened.session,
        revision: opened.revision,
        restoredTick: 16,
        finalTick: 24,
        status: 'PASS',
      });
    }
  for (const file of files) assert.equal(hash(file), hashes[file]);
  assert.equal(cases.length, 6);
} catch (error) {
  failure =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  throw error;
} finally {
  for (const client of clients) await client.dispose();
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: failure === undefined && cases.length === 6 ? 'PASS' : 'FAIL',
        qualification: 'NOT_RUN',
        scope:
          'compiled-program native SDK process boundary; not ordinary authoring or audio output',
        cases,
        failure,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ output, cases: cases.length, failure }));
}
