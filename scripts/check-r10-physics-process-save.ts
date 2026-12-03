import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { NativePhysicsSaveStore, type NativePhysicsTransfer } from '../studio/runtime-host/native-physics-save.ts';

const base = resolve('artifacts/r10-physics-process-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const files = [
  'Cargo.toml',
  'Cargo.lock',
  binary,
  'scripts/check-r10-physics-process-save.ts',
  'docs/testing/R10-PHYSICS-PROCESS-SAVE-v1.json',
  'docs/testing/R10-PHYSICS-HOST-EXTERNAL-v1.json',
  'studio/runtime-host/native-physics-save.ts',
  'studio/runtime-host/player-save-store.ts',
  ...readdirSync('crates', { recursive: true })
    .map((p) => join('crates', String(p)))
    .filter((p) => statSync(p).isFile()),
  ...['third-party/rapier2d', 'third-party/rapier3d'].flatMap((root) =>
    readdirSync(root, { recursive: true })
      .map((p) => join(root, String(p)))
      .filter((p) => statSync(p).isFile()),
  ),
];
const fingerprint = () => Object.fromEntries(files.map((p) => [p, hash(p)]));
const hashes = fingerprint();
const protocol = 'native-session/6';
const clients: Client[] = [];
type Identity = { session: string; revision: string; tick: number };
type Reply = { ok: boolean; result?: unknown; error?: { code: string } };
type Advance = { failure: unknown; ticks: unknown[] };
class Client {
  child = spawn(binary, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  stderr = '';
  pending: {
    resolve: (value: Reply) => void;
    reject: (error: Error) => void;
  } | null = null;
  closed = new Promise<number | null>((done) => this.child.once('exit', done));
  constructor() {
    clients.push(this);
    this.child.stderr.on('data', (bytes) => {
      this.stderr += String(bytes);
    });
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      const request = this.pending;
      this.pending = null;
      if (!request) return;
      try {
        request.resolve(JSON.parse(line));
      } catch (e) {
        request.reject(e as Error);
      }
    });
    this.child.on('error', (error) => this.pending?.reject(error));
    this.child.on('exit', (code) =>
      this.pending?.reject(Error(`process exited ${code}: ${this.stderr}`)),
    );
  }
  async raw(command: unknown): Promise<Reply> {
    assert.equal(this.pending, null);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error('Process response timeout')),
        20000,
      );
      this.pending = {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      this.child.stdin.write(JSON.stringify({ protocol, command }) + '\n');
    });
  }
  async ok<T = Identity>(command: unknown): Promise<T> {
    const value = await this.raw(command);
    assert.equal(value.ok, true, JSON.stringify(value));
    return value.result as T;
  }
  async stop() {
    this.child.stdin.end();
    assert.equal(await this.closed, 0, this.stderr);
  }
}
const advance = (
  client: Client,
  identity: Identity,
  sequence: number,
  tick: number,
  count: number,
) =>
  client.ok<Advance>({
    op: 'advance',
    request: {
      protocol,
      session: identity.session,
      revision: identity.revision,
      sequence,
      expected_tick: tick,
      ticks: count,
      inputs: Array.from({ length: count }, () => []),
    },
  });
const checkpoint = (client: Client, id: Identity) =>
  client.ok<NativePhysicsTransfer>({
    op: 'checkpoint_physics',
    session: id.session,
    revision: id.revision,
  });
const results: unknown[] = [];
let failure: string | null = null;
try {
  for (const dimension of ['2d', '3d']) {
    const source = JSON.parse(
      readFileSync(
        'fixtures/engine/runtime/physics-source.json',
        'utf8',
      ),
    );
    source.modules[0].code =
      "exports.run={onFixedUpdate(ctx){ctx.setState({tick:ctx.tick,random:ctx.randomU32(),zero:-0});ctx.emit('fixture:tick',{tick:ctx.tick});}};";
    if (dimension === '3d') {
      source.spatial = 'bounds3d-snapshot/1';
      source.physics.world.dimension = '3d';
      source.physics.world.gravity.push(0);
      for (const body of source.physics.world.bodies) {
        body.position.push(0);
        body.velocity.push(0);
        body.orientation = { kind: 'quaternion', xyzw: [0, 0, 0, 1] };
        if (body.shape.kind === 'box') body.shape.half_extents.push(5);
      }
      source.registry.components[0].type = 'core:transform3d';
      source.registry.components[0].fields = [
        { name: 'position', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'rotation', type: 'vec3', default: { x: 0, y: 0, z: 0 } },
        { name: 'scale', type: 'vec3', default: { x: 1, y: 1, z: 1 } },
      ];
      for (const [, data] of source.components) {
        data.component_type = 'core:transform3d';
        data.value.position.z = 0;
        data.value.rotation = { x: 0, y: 0, z: 0 };
        data.value.scale.z = 1;
      }
    }
    writeFileSync(
      join(output, `${dimension}-source.json`),
      JSON.stringify(source),
    );
    const writer = new Client(),
      reference = new Client();
    const initial = await writer.ok(source),
      ref = await reference.ok(source);
    assert.notEqual(writer.child.pid, reference.child.pid);
    // 60 ticks establishes evolved contact/solver state before saving.
    for (let tick = 0, sequence = 0; tick < 60; tick += 4, sequence++) {
      const a = await advance(writer, initial, sequence, tick, 4);
      const b = await advance(reference, ref, sequence, tick, 4);
      assert.equal(a.failure, null);
      assert.deepEqual(a.ticks, b.ticks);
    }
    const saved = await checkpoint(writer, initial);
    const storeRoot = join(output, dimension, 'saves');
    const store = new NativePhysicsSaveStore(
      storeRoot,
      'fixture:physical-save',
      source.project_revision,
      'scene:main',
    );
    store.write('campaign', saved);
    store.write('campaign', saved);
    const path = join(storeRoot, 'campaign.json'),
      originalFile = readFileSync(path);
    assert.deepEqual(store.read('campaign'), saved);
    assert.throws(
      () =>
        store.write('campaign', {
          version: 'native-physics-transfer/1',
          base64: 'A'.repeat(5 * 1024 * 1024),
        }),
      (e: unknown) => (e as { code?: string })?.code === 'SAVE_SIZE_LIMIT',
    );
    assert.deepEqual(readFileSync(path), originalFile);
    assert.throws(
      () => store.write('../escape', saved),
      (e: unknown) => (e as { code?: string })?.code === 'SAVE_SLOT_INVALID',
    );
    assert.throws(
      () =>
        new NativePhysicsSaveStore(
          storeRoot,
          'fixture:physical-save',
          'b'.repeat(64),
          'scene:main',
        ).read('campaign'),
      (e: unknown) =>
        (e as { code?: string })?.code === 'NATIVE_SAVE_REVISION_CONFLICT',
    );
    const corrupt = Buffer.from(originalFile);
    corrupt[corrupt.length - 2] ^= 1;
    writeFileSync(path, corrupt);
    assert.throws(() => store.read('campaign'));
    writeFileSync(path, originalFile);
    await writer.stop(); // The saving process has actually exited before restore.
    const expected: unknown[][] = [];
    for (let i = 0; i < 4; i++) {
      const r = await advance(reference, ref, 15 + i, 60 + 8 * i, 8);
      assert.equal(r.failure, null);
      expected.push(r.ticks);
    }
    const final = await checkpoint(reference, ref);
    const resumed: unknown[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const next = new Client();
      let id = await next.ok({
        op: 'restore_physics',
        program: source,
        checkpoint: store.read('campaign'),
      });
      assert.equal(id.tick, 60);
      assert.notEqual(id.session, initial.session);
      const before = await checkpoint(next, id);
      assert.deepEqual(before, saved);
      const invalids = [
        {
          op: 'checkpoint_physics',
          session: initial.session,
          revision: id.revision,
        },
        { op: 'restore_physics', program: source, checkpoint: saved },
        {
          op: 'restore_physics',
          expected_session: id.session,
          expected_revision: 'stale',
          program: source,
          checkpoint: saved,
        },
        {
          op: 'restore_physics',
          expected_session: id.session,
          expected_revision: id.revision,
          program: {
            ...source,
            modules: source.modules.map((m: { code: string }) => ({
              ...m,
              code: m.code + '\n// changed source',
            })),
          },
          checkpoint: saved,
        },
        {
          op: 'restore_physics',
          expected_session: id.session,
          expected_revision: id.revision,
          program: source,
          checkpoint: { ...saved, base64: '!!!!' },
        },
        {
          op: 'restore_physics',
          expected_session: id.session,
          expected_revision: id.revision,
          program: source,
          checkpoint: { ...saved, version: 'unknown' },
        },
        {
          op: 'restore_physics',
          expected_session: id.session,
          expected_revision: id.revision,
          program: source,
          checkpoint: { ...saved, base64: saved.base64.slice(4) },
        },
      ];
      const rejected: string[] = [];
      for (const command of invalids) {
        const reply = await next.raw(command);
        assert.equal(
          reply.ok,
          false,
          `negative case ${invalids.indexOf(command)}`,
        );
        assert(reply.error);
        rejected.push(reply.error.code);
        assert.deepEqual(await checkpoint(next, id), before);
      }
      const old = id;
      id = await next.ok({
        op: 'restore_physics',
        expected_session: old.session,
        expected_revision: old.revision,
        program: source,
        checkpoint: saved,
      });
      assert.notEqual(id.session, old.session);
      assert.equal(id.tick, 60);
      for (let i = 0; i < 4; i++) {
        const r = await advance(next, id, i, 60 + 8 * i, 8);
        assert.equal(r.failure, null);
        assert.deepEqual(r.ticks, expected[i]);
      }
      assert.deepEqual(await checkpoint(next, id), final);
      resumed.push({
        pid: next.child.pid,
        session: id.session,
        finalTick: 92,
        rejected,
      });
      await next.stop();
    }
    results.push({
      dimension,
      writerPid: writer.child.pid,
      writerExit: writer.child.exitCode,
      referencePid: reference.child.pid,
      slotHash: hash(path),
      savedBytes: Buffer.from(saved.base64, 'base64').length,
      resumed,
    });
    await reference.stop();
  }
  assert.deepEqual(
    fingerprint(),
    hashes,
    'Sources or binary changed during evidence run',
  );
} catch (e) {
  failure = String(e);
} finally {
  for (const client of clients)
    if (client.child.exitCode === null && client.child.signalCode === null)
      client.child.kill();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      results,
      failure,
      boundary:
        'Debug native process + shared atomic host store. No Studio/Player mailbox/UI integration or performance qualification.',
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} physical process save ${output}`);
if (failure) throw Error(failure);
