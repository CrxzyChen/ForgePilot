import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

// Input is an archived ordinary-project run; this additional probe tests compiled
// multi-root mapping and shared budgets, not a second authoring compiler.
const input = resolve(process.argv[2]!);
const player = resolve('target/debug/ai-game-player.exe');
const base = resolve('artifacts/r10-physics-prefab-batch-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const files = [
  ...nativeRuntimeEvidenceSources(),
  player,
  'scripts/check-r10-physics-prefab-batch.ts',
  'docs/testing/R10-PHYSICS-PREFAB-BATCH-v1.json',
  ...['2d', '3d'].map((dim) => join(input, `${dim}-prefab-payload.json`)),
];
const fingerprint = () =>
  Object.fromEntries(files.map((path) => [path, hash(path)]));
const hashes = fingerprint();
const cases = [];
try {
  for (const dimension of ['2d', '3d']) {
    const payload = JSON.parse(
      readFileSync(join(input, `${dimension}-prefab-payload.json`), 'utf8'),
    );
    const program = payload.runtime.native.program;
    program.physics.world.capacity = 512;
    const object = program.registry.prefabs['asset:body'].objects[0];
    const body = program.physics_prefabs.catalog.prefabs['asset:body'][0];
    const objects = [],
      bodies = [];
    for (let i = 0; i < 64; i++) {
      const id = `source:part-${i}`;
      const next = structuredClone(object);
      next.id = id;
      next.state.parent = null;
      next.components['instance:t'].value.position.x = 100 + 3 * i;
      objects.push(next);
      const physical = structuredClone(body);
      physical.id = id;
      physical.transform.object = id;
      bodies.push(physical);
    }
    program.registry.prefabs['asset:body'] = {
      root: 'source:part-0',
      objects: objects.reverse(),
    };
    program.physics_prefabs.catalog.prefabs['asset:body'] = bodies.reverse();
    const zero = dimension === '2d' ? [0, 0] : [0, 0, 0];
    const offset = dimension === '2d' ? [0, 5] : [0, 5, 0];
    program.modules[0].code = `
function denied(f,code){try{f();}catch(e){if(e.code===code)return;throw e;}throw Error('expected '+code);}
exports.run={onFixedUpdate(ctx){
 const create=instance=>ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance,translation:instance.endsWith('b')?${JSON.stringify(offset)}:${JSON.stringify(zero)}});
 const fill=()=>{const commands=Array.from({length:64},()=>({kind:'velocity',body:'fixture:body',value:${JSON.stringify(zero)}}));ctx.commandPhysics({dimension:'${dimension}',commands});ctx.commandPhysics({dimension:'${dimension}',commands});};
 if(ctx.tick===0){
  const a=create('fixture:batch-a');
  denied(()=>create('fixture:batch-a'),'SDK_PHYSICS_COMMAND_CONFLICT');
  const b=create('fixture:batch-b');
  if(Object.keys(a).length!==64||Object.keys(b).length!==64)throw Error('mapping size');
  for(const [source,id] of Object.entries(a))if(b[source]!==id.replace('fixture:batch-a','fixture:batch-b'))throw Error('instance mapping');
  ctx.setState(a);fill();
  denied(()=>create('fixture:batch-c'),'SDK_PHYSICS_COMMAND_LIMIT');
  denied(()=>ctx.commandPhysics({dimension:'${dimension}',commands:[{kind:'velocity',body:'fixture:body',value:${JSON.stringify(zero)}}]}),'SDK_PHYSICS_COMMAND_LIMIT');
 }else if(ctx.tick===1){
  const a=ctx.getState(),b=Object.fromEntries(Object.entries(a).map(([source,id])=>[source,id.replace('fixture:batch-a','fixture:batch-b')]));
  for(const map of [a,b])for(let i=0;i<64;i++){
   const id=map['source:part-'+i],x=ctx.readField(id,'instance:t','/position/x');
   if(Math.abs(x-(100+3*i))>.0001)throw Error('wrong indexed pose '+id+' '+x);
   ctx.destroyPhysicsObject(id);
  }
  fill();
 }else if(ctx.tick===2){
  if(ctx.queryObjects().length!==3)throw Error('residual object');
  ctx.setState(create('fixture:batch-a'));
 }else{
  if(ctx.queryObjects().length!==67)throw Error('reused ID missing');
  const map=ctx.getState();for(let i=0;i<64;i++)if(Math.abs(ctx.readField(map['source:part-'+i],'instance:t','/position/x')-(100+3*i))>.0001)throw Error('reused pose');
 }
}};`;
    const packagePath = join(output, `${dimension}-payload.json`);
    const requestPath = join(output, `${dimension}-request.json`);
    const observationPath = join(output, `${dimension}-observation.json`);
    writeFileSync(packagePath, JSON.stringify(payload));
    writeFileSync(requestPath, JSON.stringify({ ticks: 4, inputs: [] }));
    const child = spawnSync(
      player,
      [
        '--package',
        packagePath,
        '--observe-runtime',
        observationPath,
        '--request',
        requestPath,
      ],
      {
        cwd: output,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 45000,
        env: {
          NODE_ENV: 'test',
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          PATH: join(process.env.SystemRoot!, 'System32'),
        },
      },
    );
    const log = `${child.stdout ?? ''}\n${child.stderr ?? ''}`;
    const logPath = join(output, `${dimension}-player.txt`);
    writeFileSync(logPath, log);
    assert.equal(child.status, 0, String(child.error ?? log));
    const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
    assert.equal(observed.tick, 4);
    assert.equal(
      new Set(
        observed.components.map(([key]: [{ object: string }]) => key.object),
      ).size,
      67,
    );
    cases.push({
      dimension,
      pid: child.pid,
      bodiesPerPrefab: 64,
      peakBirths: 128,
      sharedIntentLimit: 256,
      files: Object.fromEntries(
        [packagePath, requestPath, observationPath, logPath].map((path) => [
          path,
          hash(path),
        ]),
      ),
    });
  }
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        cases,
        scope:
          'Compiled multi-root physical Prefab mapping, duplicate reservations, shared birth/motion/removal budgets, complete removal and ID reuse in 2D/3D independent Player. Not ordinary authoring or performance qualification.',
      },
      null,
      2,
    ),
  );
  console.log('PASS multi-root physical prefab batch', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      { status: 'FAIL', hashes, cases, error: String(error) },
      null,
      2,
    ),
  );
  throw error;
}
