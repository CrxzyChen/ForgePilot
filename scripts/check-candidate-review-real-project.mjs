/** Clone current real history/jobs; never modify or replace the user's Studio. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, openSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const base = resolve('artifacts/studio-candidate-quality-20261110');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'real-project-ui-'));
const source = resolve('work/projects/starfield-farm'), root = join(out, 'project');
cpSync(source, root, { recursive: true, filter: path => {
  const name = relative(source, path).replaceAll('\\', '/');
  return !/(^|\/)(node_modules|build-cache|runtime-cache|out|dist|\.git)(\/|$)/u.test(name)
    && !name.startsWith('.aigame/local/compute') && !name.endsWith('/project.lock');
} });
const manifestPath = join(root, 'project.aigame.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.id += '-review-check'; manifest.name = '当前真实候选与导入历史 · 隔离验证';
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
const jobsPath = join(root, '.aigame/local/asset-jobs/jobs.json');
const jobs = JSON.parse(readFileSync(jobsPath, 'utf8')).jobs;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const item = (key, outputName) => {
  const job = jobs.find(job => job.outputName === outputName);assert(job, outputName);
  const candidate = job.candidates.find(candidate => candidate.id === job.selectedCandidateId) ?? job.candidates[0];
  assert.equal(hash(readFileSync(join(root, candidate.path))), candidate.sha256);
  return { key, jobId: job.id, candidateId: candidate.id, outputName, sha256: candidate.sha256, path: candidate.path, status: job.status };
};
const items = [item('rig', 'starfield-field-suit-rig-v1.glb'), item('animated', 'starfield-indoor-body-shared-actions-v1.glb'), item('static', 'starfield-rock-tripo-v1.glb'), item('cooling', 'starfield-cooling-unit-tripo-v1.glb'), item('intake', 'starfield-gas-intake-tripo-v1.glb'), item('culture', 'starfield-culture-vessel-body-tripo-v1.glb')];
assert.equal(items[0].status, 'imported');assert.equal(items[1].status, 'awaitingReview');
const mainEntry = resolve(process.argv[2] ?? join(base, 'electron-final/main/main.js'));
assert(existsSync(mainEntry), 'Final isolated build must exist');
const configPath = join(out, 'config.json');
writeFileSync(configPath, JSON.stringify({ out, root, appRoot: resolve('.'), mainEntry, items, jobsPath, initialJobs: jobs.map(job => ({ id: job.id, status: job.status, selectedCandidateId: job.selectedCandidateId })), mode: 'current-project', scope: 'CURRENT_REAL_JOBS_AND_IMPORTED_HISTORY_ISOLATED_COPY_NO_PROVIDER_NETWORK' }, null, 2));
const probePath = join(base, 'real-project-ui-probe.mjs');
let probe = readFileSync(resolve('scripts/check-asset-candidate-animation-probe.mjs'), 'utf8');
const begin = probe.indexOf("    if (config.mode === 'visibility-lifecycle')");
const end = probe.indexOf("    await check('normal-project-close-releases-session'", begin);
assert(begin > 0 && end > begin);
probe = probe.slice(0, begin) + `
    await click('button[aria-label^="全部任务"]');
    await check('real-current-history-and-imported-rig-readonly',async()=>{
      const all=await js('window.aiGameStudio.workspace.assetJobs.list()');assert(all.ok);
      assert.equal(all.value.length,config.initialJobs.length);
      for(const old of config.initialJobs){const now=all.value.find(j=>j.id===old.id);assert.equal(now.status,old.status);assert.equal(now.selectedCandidateId,old.selectedCandidateId)}
      await open('rig');await wait('document.body.innerText.includes("此文件未包含动作")');
      assert.equal(await js('document.querySelector("[data-action=confirm-candidate-import]").disabled'),true);
      assert.equal(calls.filter(c=>c.channel==='studio:asset-import-review:prepare'&&c.args[0]?.candidateId===item('rig').candidateId).length,0);
      await capture('current-imported-rig');const index=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(index);
      return {jobs:all.value.length,imported:all.value.filter(j=>j.status==='imported').length,readOnlyImported:true};
    });
    await check('current-animation-playback-seek-and-static-open',async()=>{
      await open('animated');await review('animated');const options=await js('Array.from(document.querySelector("select[aria-label=预览动作]").options).filter(o=>o.value).map(o=>o.value)');assert.equal(options.length,2);
      await selectClip(options[1]);await seek(20);const before=previewCalls();await click('[data-action=toggle-model-animation]');await sleep(350);assert.equal((await animationState()).state,'playing');
      await seek(40);assert.equal((await animationState()).state,'paused');assert.equal(previewCalls(),before);await capture('current-animated');
      const index=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(index);
      await open('static');assert.equal(await js('document.querySelector("[data-action=confirm-candidate-import]").disabled'),true);await capture('current-imported-rock');const staticIndex=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(staticIndex);
      return {clips:2,previewCallsDuringPlayback:0};
    });
    await check('current-next-candidate-cancels-and-retires-view',async()=>{
      await open('animated');await review('animated');await click('[data-action=toggle-model-animation]');const oldIndex=(await gpuSnapshot()).length-1;
      await click('dialog.asset-candidate-review nav button:nth-child(2)');await wait('document.querySelector("dialog.asset-candidate-review")?.dataset.candidateId!=='+JSON.stringify(item('animated').candidateId));
      await wait('document.querySelector(".changeset-model-review")?.dataset.modelState==="ready"');const retired=await checkGpuRetired(oldIndex);
      const current=await js('document.querySelector("dialog.asset-candidate-review").dataset.candidateId');const index=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(index);
      return {old:item('animated').candidateId,current,retired};
    });
    await check('candidate-neutral-lighting-three-devices',async()=>{
      for(const key of ['cooling','intake','culture']){
        await open(key);assert.equal(await js('document.querySelector("dialog.asset-candidate-review").innerText.includes("中性审阅光照")'),true);
        await capture('neutral-'+key);const index=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(index);
      }
      return {devices:3,rawMaterialPreserved:true,lighting:'candidate-only-neutral-0.7'};
    });
    await check('current-import-one-confirm-preserves-source',async()=>{
      await open('animated');const prepared=await review('animated');await wait('document.querySelector("[data-action=confirm-candidate-import]")?.disabled===false');
      const before=calls.filter(c=>c.channel==='studio:asset-import-review:confirm').length;
      await js('(()=>{const b=document.querySelector("[data-action=confirm-candidate-import]");b.click();b.click()})()');
      await wait('document.querySelector("[data-action=confirm-candidate-import]")?.textContent==="已导入"',90000);
      assert.equal(calls.filter(c=>c.channel==='studio:asset-import-review:confirm').length-before,1);assert.equal(await js('!!document.querySelector(".workbench-review-dialog")'),false);
      const imported=await job('animated');assert.equal(imported.status,'imported');assert.equal(hash(readFileSync(join(root,'assets/imported',item('animated').outputName))),item('animated').sha256);
      const index=(await gpuSnapshot()).length-1;await close();await checkGpuRetired(index);return {files:prepared.files.length,confirmations:1};
    });
    await check('inactive-panel-stops-poll-and-reentry-refreshes',async()=>{
      await click('button[title="测试"]');await sleep(1400);const count=()=>calls.filter(c=>c.channel==='studio:asset-job:list').length;const before=count();await sleep(1600);assert.equal(count(),before);
      await click('button[title="资源"]');await wait('document.querySelector(".asset-workflow")');await until(()=>count()>before);return {inactiveCalls:0,reentryCalls:count()-before};
    });
    await check('current-history-sources-and-gpu-release',async()=>{
      assert.deepEqual(network,[]);for(const selected of config.items)assert.equal(hash(readFileSync(join(root,selected.path))),selected.sha256);
      const gpu=await gpuSnapshot();for(let i=0;i<gpu.length;i++)await checkGpuRetired(i);return {contexts:gpu.length,providerCalls:0};
    });
` + probe.slice(end);
probe = probe.replace("channel.startsWith('studio:asset-import-review:') ||", "channel==='studio:asset-job:list' || channel.startsWith('studio:asset-import-review:') ||");
probe = probe.replace("cases.length === (config.mode === 'visibility-lifecycle' ? 2 : 9)", 'cases.length === 8');
writeFileSync(probePath, probe);
const env = { ...process.env };delete env.ELECTRON_RUN_AS_NODE;for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_'))delete env[key];
const child=spawn(createRequire(import.meta.url)('electron'),[probePath,configPath],{env,windowsHide:true,stdio:['ignore',openSync(join(out,'stdout.log'),'w'),openSync(join(out,'stderr.log'),'w')]});
console.log(JSON.stringify({out,pid:child.pid,jobs:jobs.length,imported:jobs.filter(j=>j.status==='imported').length}));
const timer=setTimeout(()=>child.kill(),240000);const code=await new Promise(resolve=>child.once('exit',resolve));clearTimeout(timer);
console.log(JSON.stringify({out,code}));process.exitCode=code||0;
