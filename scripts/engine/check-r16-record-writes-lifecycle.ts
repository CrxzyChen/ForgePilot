import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const baselinePath = 'artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-MQFY4w/result.json';
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
assert.equal(baseline.status, 'FAIL');
assert.equal(baseline.cases[0].status, 'PASS');
assert.equal(baseline.cases[1].status, 'FAIL');
assert.deepEqual(baseline.changedInputs, []);
assert.deepEqual(baseline.skips, []);
for (const [path, hash] of Object.entries({ ...baseline.hashes, ...baseline.artifactHashes }))
  assert.equal(hashFile(path), hash, path);
const prior = dirname(baseline.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-record-writes-lifecycle');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
const allFiles = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const probePath = join(prior, 'probe.mjs');
const original = readFileSync(probePath, 'utf8');
const oldPaths = `const out=${JSON.stringify(prior)},root=${JSON.stringify(join(prior, 'project'))},appRoot=${JSON.stringify(join(prior, 'app'))};`;
const newPaths = `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(join(prior, 'app'))};`;
const edits = [
  {before:oldPaths,after:newPaths},
  {before:"write('process-observations',processObservations)",after:"write('process-observation-'+observation+'-'+attempt,{observation,label,sample})"},
  {before:"write('cycles',cycles)",after:"write('cycle-'+cycle,sample)"},
];
let candidate=original;
for(const e of edits){assert.equal(candidate.split(e.before).length,2,e.before);candidate=candidate.replace(e.before,e.after);}
let restored=candidate;for(const e of [...edits].reverse())restored=restored.replace(e.after,e.before);assert.equal(restored,original);
const entry = join(out, 'probe.mjs');
writeFileSync(entry, candidate);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});
writeFileSync(join(out,'syntax.json'),JSON.stringify({exit:syntax.status,stdout:syntax.stdout,stderr:syntax.stderr}));
assert.equal(syntax.status,0,syntax.stderr);
const specialization = join(out, 'specialization.json');
writeFileSync(specialization, JSON.stringify({ baseline: baselinePath, original: probePath,
  originalSha256: hashFile(probePath), candidate: entry, candidateSha256: hashFile(entry),
  edits,
  productBuild: join(prior, 'app/dist/electron'), productChange: false,
  scope: 'Only diagnostic paths and two growing-array write calls changed. Complete per-row records are reconstructed in the runner after child exit. Original arrays,observer and assertions preserved.' }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const inputs = [...Object.keys(baseline.hashes), baselinePath, probePath, electron,
  ...Object.keys(baseline.artifactHashes).filter(p => resolve(p).startsWith(resolve(prior, 'app/dist/electron') + '\\')),
  ...allFiles(root).filter(p => !p.includes('.aigame\\local')),
  'scripts/engine/check-r16-record-writes-lifecycle.ts', 'scripts/engine/evidence.ts',
  'docs/testing/R16-LIFECYCLE-RECORD-WRITES.json'];

await runEngineGate('R16', 'r16-record-writes-lifecycle/1', 'record-writes-lifecycle',
  'SAME_BUILD_RECORD_WRITES_ONLY_DIAGNOSTIC_NOT_QUALIFICATION', [
    { id: 'same-build-original-thirty-cycle-functional-observations', async run() {
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      for (const key of Object.keys(env))
        if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
      const started = Date.now();
      const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', data => { stdout += data; process.stdout.write(data); });
      child.stderr.on('data', data => { stderr += data; });
      const timer = setTimeout(() => child.kill(), 600000);
      const exit = await new Promise<number | null>((yes, no) => {
        child.on('close', yes); child.on('error', no);
      }).finally(() => clearTimeout(timer));
      writeFileSync(join(out, 'process.json'), JSON.stringify({ executable: electron, argv: [entry], exit,
        elapsedMs: Date.now() - started, stdout, stderr }, null, 2));
      // The measured parent has exited. Reconstruct exact original aggregate shapes
      // here, retaining every sample and requiring contiguous original identities.
      const cycleFiles = readdirSync(out).filter(f=>/^cycle-\d+[.]json$/.test(f));
      const completed = cycleFiles.map(f=>JSON.parse(readFileSync(join(out,f),'utf8'))).sort((a,b)=>a.cycle-b.cycle);
      assert.equal(completed.length,30);completed.forEach((c,i)=>assert.equal(c.cycle,i));
      const observationFiles = readdirSync(out).filter(f=>/^process-observation-\d+-\d+[.]json$/.test(f));
      const observations: Array<{observation:number;label:string;attempts:Array<{attempt:number}>}> = [];
      for(const f of observationFiles){const r=JSON.parse(readFileSync(join(out,f),'utf8'));
        assert.equal(f,`process-observation-${r.observation}-${r.sample.attempt}.json`);
        assert.deepEqual(Object.keys(r).sort(),['label','observation','sample']);
        const row=observations[r.observation]??={observation:r.observation,label:r.label,attempts:[]};
        assert.equal(row.label,r.label);row.attempts.push(r.sample);
      }
      assert.equal(observations.length,61);
      for(let i=0;i<61;i++){const row=observations[i]!;assert(row);assert.equal(row.observation,i);
        row.attempts.sort((a,b)=>a.attempt-b.attempt);assert(row.attempts.length>=1&&row.attempts.length<=3);
        row.attempts.forEach((a,j)=>assert.equal(a.attempt,j));
      }
      writeFileSync(join(out,'cycles.json'),JSON.stringify(completed,null,2));
      writeFileSync(join(out,'process-observations.json'),JSON.stringify(observations,null,2));
      writeFileSync(join(out,'reconstruction.json'),JSON.stringify({childExit:exit,cycles:completed.length,observations:observations.length,attempts:observationFiles.length,afterChildExit:true},null,2));
      const rawPath = join(out, 'workbench-result.json');
      const raw = JSON.parse(readFileSync(rawPath, 'utf8'));
      assert.equal(exit, 0); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 30);
      assert.deepEqual(raw.errors, []); assert.equal(raw.cases.length, 1);
      assert(raw.cases.every((c: { status: string }) => c.status === 'PASS'));
      assert.equal(raw.consoleErrors.filter((e: { level: number }) => e.level >= 3).length, 0);
      return { receipt: rawPath, cycles: 30, originalAssertionsPreserved: true, specialization };
    } },
    { id: 'every-original-close-boundary-with-original-memory-and-time-budgets', run() {
      const cycles = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8')) as Array<{
        cycle: number; closeMs: number; audioReady: { liveCursors: number };
        audioClosed: { liveCursors: number; contexts: unknown[] };
        afterCloseTree: { rssBytes: number; rootBirth: string; processes: Array<{ status: string }> };
      }>;
      assert.equal(cycles.length, 30);
      const warm = cycles[0]!.afterCloseTree;
      const measurements = cycles.map(c => ({ cycle: c.cycle, closeMs: c.closeMs,
        rssMiB: c.afterCloseTree.rssBytes / 1048576,
        growthMiB: (c.afterCloseTree.rssBytes - warm.rssBytes) / 1048576,
        rootBirth: c.afterCloseTree.rootBirth, audio: c.audioClosed }));
      const path = join(out, 'cycle-budgets.json');
      writeFileSync(path, JSON.stringify({ measurements, postCycleGrowthBudgetMiB: 32, closeBudgetMs: 2000 }, null, 2));
      for (const c of cycles) {
        assert.equal(c.afterCloseTree.rootBirth, warm.rootBirth);
        assert(c.afterCloseTree.processes.every(p => p.status === 'MEASURED'));
        assert.equal(c.audioReady.liveCursors, 32); assert.equal(c.audioClosed.liveCursors, 0);
        assert.equal(c.audioClosed.contexts.length, 0);
      }
      assert(measurements.every(c => c.growthMiB <= 32), 'Post-cycle RSS growth exceeded32MiB');
      assert(measurements.every(c => c.closeMs <= 2000), 'Close exceeded2000ms');
      return { measurements: path, cycles: 30 };
    } },
  ], [...new Set(inputs)], () => allFiles(out).filter(p => !p.includes('\\project\\')));
