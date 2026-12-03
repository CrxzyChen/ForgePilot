import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-physics-definition-restore-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const projects = ['2d', '3d'].flatMap((dim) =>
  ['initial', 'born', 'reborn'].map((origin) => {
    const root = join(output, `${dim}-${origin}`);
    cpSync(`artifacts/r10-physics-studio-save-v1/run-NwvVNR/${dim}`, root, {
      recursive: true,
    });
    if (origin !== 'initial') {
      const path = join(root, 'scripts/runtime.json');
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      manifest.prefabs = ['prefabs/save-body.prefab.json'];
      manifest.physics_prefabs = 'native-physics-prefabs/1';
      writeFileSync(path, JSON.stringify(manifest));
      const target = origin === 'born' ? 'fixture:born' : 'fixture:body';
      writeFileSync(
        join(root, 'scripts/physical.ts'),
        `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
${origin === 'reborn' ? "if(ctx.tick===0)ctx.destroyPhysicsObject!('fixture:body');" : ''}
if(ctx.tick===${origin === 'born' ? 0 : 1})ctx.instantiatePhysicsPrefab!({prefab:'asset:save-body',instance:'${target}',translation:${JSON.stringify(dim === '2d' ? [5, 0] : [5, 0, 0])}});
}});`,
      );
    }
    return { dim, root, origin };
  }),
);
const files = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  'scripts/check-r10-physics-definition-authority.ts',
  'docs/testing/R10-PHYSICS-DEFINITION-RESTORE-v1.json',
  'docs/testing/R10-PHYSICS-DEFINITION-RESTORE-v2.json',
  ...projects.flatMap(({ root }) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
  ),
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const rows: unknown[] = [];
let failure: string | undefined;
try {
  for (const { dim, root, origin } of projects)
    for (let repetition = 0; repetition < 3; repetition++) {
      const session = await NativeProjectSession.open(root, binary, {
        observe: true,
      });
      try {
        const store = new PlayerSaveStore(
          join(output, `${dim}-${origin}-saves-${repetition}`),
          'fixture:definition-restore',
        );
        assert.equal(
          (await session.advance(origin === 'initial' ? [[]] : [[], [], []]))
            .failure,
          null,
        );
        await session.savePersistent(store, 'valid');
        await session.loadPersistent(store, 'valid');
        const target = origin === 'born' ? 'fixture:born' : 'fixture:body';
        const keys = ['instance:c', 'instance:r', 'instance:t'].map(
          (component) => ({ object: target, component }),
        );
        const before = session.observe(keys);
        const saved = store.read('valid');
        assert.equal(saved.status, 'loaded');
        if (saved.status !== 'loaded') throw Error('Missing save');
        const envelope = saved.data as {
          checkpoint: { version: string; base64: string };
        };
        const bytes = Buffer.from(envelope.checkpoint.base64, 'base64');
        assert.equal(bytes.subarray(0, 8).toString(), 'AIGEXEC1');
        const length = bytes.readUInt32LE(8);
        const metadata = bytes.subarray(48, 48 + length).toString();
        for (const [component, pattern] of [
          ['instance:c', /("size":\{"x":)1(\.0)?(?=,)/u],
          ['instance:r', /("mass":)1(\.0)?(?=[,}])/u],
          ['instance:t', /("scale":\{"x":)1(\.0)?(?=,)/u],
        ] as const) {
          const start = metadata.indexOf(
            JSON.stringify({ object: target, component }),
          );
          assert(start >= 0, 'Expected component record');
          const next = metadata.indexOf('],[', start);
          const end = next < 0 ? metadata.length : next;
          const changed =
            metadata.slice(0, start) +
            metadata.slice(start, end).replace(pattern, '$12$2') +
            metadata.slice(end);
          assert.notEqual(changed, metadata, 'Expected collider width fixture');
          const payload = Buffer.from(changed);
          const solver = bytes.subarray(48 + length);
          const header = Buffer.from(bytes.subarray(0, 48));
          header.writeUInt32LE(payload.length, 8);
          createHash('sha256')
            .update('native-physics-execution-save/1')
            .update(header.subarray(8, 16))
            .update(payload)
            .update(solver)
            .digest()
            .copy(header, 16);
          store.write('changed', saved.dataVersion, {
            ...envelope,
            checkpoint: {
              ...envelope.checkpoint,
              base64: Buffer.concat([header, payload, solver]).toString(
                'base64',
              ),
            },
          });
          let code: string | null = null;
          try {
            await session.loadPersistent(store, 'changed');
          } catch (error) {
            code = (error as { code?: string }).code ?? String(error);
          }
          const after = session.observe(keys);
          rows.push({
            dim,
            origin,
            component,
            repetition,
            code,
            before,
            after,
            preserved: JSON.stringify(before) === JSON.stringify(after),
          });
        }
      } finally {
        await session.close();
      }
    }
  for (const row of rows as Array<{
    code: string | null;
    preserved: boolean;
  }>) {
    assert.equal(
      row.code,
      'SDK_PHYSICS_CHECKPOINT_INVALID',
      'Changed physical definition was not rejected',
    );
    assert.equal(row.preserved, true);
  }
} catch (error) {
  failure = String(error);
}
const sourceHashesVerified =
  JSON.stringify(fingerprint()) === JSON.stringify(hashes);
if (!sourceHashesVerified) failure = 'Sources changed during probe';
const status = failure ? 'FAIL' : 'PASS';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      qualification: 'NOT_RUN',
      hashes,
      sourceHashesVerified,
      rows,
      failure,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, failure }));
process.exitCode = failure ? 1 : 0;
