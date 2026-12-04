import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { regionState } from './region-companion-source.mjs';
import { evidence, portableEvidence, sha, verifyJourney, write } from './region-resident-journey.mjs';

const run = resolve(process.argv[2]), binary = resolve('target/debug/game-runtime.exe');
assert([portableEvidence,evidence].includes(dirname(run)));
const {seed,actors} = JSON.parse(fs.readFileSync(join(run,'source.json')));
const state = path => regionState(path,actors);
const out = fs.mkdtempSync(join(run,'ticks-'));
const result = { out, runtime:sha(binary), baseline:seed };
let host;
const step = async (pressed = false) => host.advance([[{action:'input:wave-toggle',phase:'value',value:Number(pressed)}]]);
async function advance(count, pulse = false) {
  for (let i=0;i<count;i++) { const r = await step(pulse && i === 0); assert.equal(r.failure,null,JSON.stringify(r.failure)); }
}
const retire = async () => {
  await host?.close('retire-compiler');
  host = undefined;
  await NativeSessionHost.shutdownIdleWorkers();
};
async function open(project, saves) {
  return NativeSessionHost.open(project,binary,{observe:false,persistence:{root:saves,gameId:'fixture:map'}});
}
async function save(slot) {
  const receipt = await host.savePersistent(slot);
  assert.equal(receipt.status,'saved',JSON.stringify(receipt)); return receipt;
}
try {
  const legacyDir = join(out,'legacy'); fs.mkdirSync(legacyDir);
  host = await open(seed,legacyDir);
  await advance(35); await advance(24,true);
  await save('east');
  const eastFile = join(legacyDir,'east.json'), eastHash = sha(eastFile), oldEast = state(eastFile);
  assert.equal(oldEast.focusX,20000); assert.equal(oldEast.roles.length,256); assert.equal(oldEast.births,128);
  result.originalFailure = (await step(true)).failure;
  assert.equal(result.originalFailure?.code,'SDK_OBJECT_LIFETIME_INVALID');
  await retire(); host = await open(seed,legacyDir);
  result.originalReload = await host.loadPersistent('east'); assert.equal(result.originalReload.status,'loaded');
  await advance(1); result.originalRetry = (await step(true)).failure; assert.deepEqual(result.originalRetry,result.originalFailure);
  assert.equal(sha(eastFile),eastHash); await retire();
  if (dirname(run) === evidence) {
    const historic = join(dirname(seed),'saves','east.json'), historicHash = sha(historic);
    const oldSlots = join(out,'old-binary-save'); fs.mkdirSync(oldSlots);
    const copy = join(oldSlots,'east.json'); fs.copyFileSync(historic,copy);
    host = await open(seed,oldSlots);
    const historicLoad = await host.loadPersistent('east');
    assert.equal(historicLoad.status,'loaded',JSON.stringify(historicLoad));
    await save('loaded-proof');
    assert.deepEqual(regionState(join(oldSlots,'loaded-proof.json')), regionState(historic));
    await advance(1);
    const historicRetry = (await step(true)).failure; assert.deepEqual(historicRetry,result.originalFailure);
    assert.equal(sha(historic),historicHash); assert.equal(sha(copy),historicHash);
    result.oldBinarySave = {historic,sourceSha256:historicHash,load:historicLoad,retry:historicRetry,
      exactRoles:regionState(historic).roles.length,untouched:true};
    await retire();
  } else result.oldBinarySave = {status:'NOT_RUN',reason:'Historical binary and campaign are archive-only'};

  const project = join(run,'project'), saves = join(out,'slots');
  const first = join(out,'first'), resume = join(out,'resume');
  fs.mkdirSync(first); fs.mkdirSync(resume); fs.mkdirSync(saves);
  const capture = async (dir,slot) => { await save(slot); fs.copyFileSync(join(saves,slot+'.json'),join(dir,slot+'.json')); };
  host = await open(project,saves);
  await advance(35); await capture(first,'west-start');
  // Tick 36 commits the first movement. Tick 37 actually unloads west.
  await advance(1,true); await capture(first,'last-resident');
  await advance(1); await capture(first,'first-dormant');
  await advance(22); await capture(first,'east-before-recruit');
  await advance(3,true); await capture(first,'east-campaign');
  await advance(64); await capture(first,'east-wait');
  const savePath = join(saves,'east-campaign.json'), savedHash = sha(savePath);
  await retire(); host = await open(project,saves);
  result.load = await host.loadPersistent('east-campaign'); assert.equal(result.load.status,'loaded');
  await advance(65); await capture(resume,'east-loaded');
  await advance(20,true); await capture(resume,'last-dormant');
  await advance(1); await capture(resume,'first-awake');
  await advance(4); await capture(resume,'west-return'); await advance(64); await capture(resume,'west-wait');
  assert.equal(savedHash,sha(savePath));
  result.journey = verifyJourney(out,actors);
  const adjacent = (dir,a,b) => [a,b].map(slot => state(join(dir,slot+'.json')));
  const [west,last] = adjacent(first,'last-resident','first-dormant');
  const [arrived,awake] = adjacent(resume,'last-dormant','first-awake');
  assert.equal(west.roles.length,256); assert.equal(last.roles.length,2); assert.equal(last.tick,west.tick+1);
  assert.equal(arrived.roles.length,2); assert.equal(awake.roles.length,256); assert.equal(awake.tick,arrived.tick+1);
  result.transition = {westDepart:[west.tick,last.tick],westReturn:[arrived.tick,awake.tick]};
  result.status='PASS';
} catch(error) {result.status='FAIL';result.error=String(error.stack ?? error);process.exitCode=1;}
finally {await retire();write(join(out,'result.json'),result);console.log(out,result.status,result.error ?? '');}
