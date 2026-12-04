import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DocumentSession } from '../studio/electron/renderer/features/documents/document-session.ts';
import { SourceHandoffCoordinator, type SourceChoice, type SourceSaveResult } from '../studio/electron/renderer/features/documents/source-handoff.ts';
import { validateSourceHandoff, type SourceHandoff } from '../studio/contracts/source-handoff.ts';
import { verifySourceHandoff } from '../studio/workspace/source-handoff.ts';
import { NativePreviewService, validatePreviewArguments } from '../studio/workspace/native-preview-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const evidenceRoot = resolve('artifacts/engine-product/N14/01-source-handoff');
mkdirSync(evidenceRoot, { recursive: true });
const out = mkdtempSync(join(evidenceRoot, 'unit-'));
const passed: string[] = [];
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const path = 'scripts/test.ts';
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function setup() {
  const session = new DocumentSession([{ path, kind: 'code', title: 'test', pinned: false }]);
  session.installRead(path, session.generation(path), { source: 'base', hash: sha('base') });
  const owner = new SourceHandoffCoordinator();
  const edit = (source: string) => session.updateBuffers(current => ({ ...current, [path]: { ...current[path]!, source } }));
  let calls = 0, writes = 0;
  const save = (p: string, buffer: Parameters<DocumentSession['save']>[1]) => session.save(p, buffer, async () => {
    writes++; return { source: buffer.source, hash: sha(buffer.source) };
  });
  const run = (choice: SourceChoice = 'save', savePort: (p: string, buffer: Parameters<DocumentSession['save']>[1]) => Promise<SourceSaveResult> = save) => owner.run(session, 'D:/fixture', '运行', {
    choose: async () => choice, save: savePort,
  }, async source => { calls++; validateSourceHandoff(source); return source; });
  return { session, owner, edit, save, run, calls: () => calls, writes: () => writes };
}
async function test(name: string, body: () => Promise<void> | void) { await body(); passed.push(name); }
await test('clean confirmed hash; no write', async () => {
  const f = setup(); assert.equal((await f.run())?.files[0]?.hash, sha('base')); assert.equal(f.writes(), 0);
});
await test('autosave off dirty save; actual receipt hash', async () => {
  const f = setup(); f.edit('new'); assert.equal((await f.run())?.files[0]?.hash, sha('new')); assert.equal(f.calls(), 1);
});
await test('explicit saved version retains draft', async () => {
  const f = setup(); f.edit('draft'); assert.equal((await f.run('saved'))?.files[0]?.hash, sha('base'));
  assert.equal(f.session.getSnapshot().buffers[path]?.source, 'draft'); assert.equal(f.writes(), 0);
});
await test('cancel dispatches and writes nothing', async () => {
  const f = setup(); f.edit('draft'); assert.equal(await f.run('cancel'), undefined); assert.equal(f.calls()+f.writes(), 0);
});
await test('existing save is awaited, not mistaken for completion', async () => {
  const f = setup(); f.edit('pending'); const disk = deferred<{source:string;hash:string}>();
  const saving = f.session.save(path, f.session.getSnapshot().buffers[path]!, () => disk.promise);
  const handoff = f.run(); await Promise.resolve(); assert.equal(f.calls(), 0);
  disk.resolve({ source: 'pending', hash: sha('pending') }); await saving;
  assert.equal((await handoff)?.files[0]?.hash, sha('pending')); assert.equal(f.writes(), 0);
});
await test('saved selection rejects ambiguous active write', async () => {
  const f = setup(); f.edit('pending'); const disk = deferred<{source:string;hash:string}>();
  const saving = f.session.save(path, f.session.getSnapshot().buffers[path]!, () => disk.promise);
  await assert.rejects(f.run('saved'), /SAVE_PENDING/u); assert.equal(f.calls(), 0);
  disk.resolve({source:'pending',hash:sha('pending')}); await saving;
});
await test('pending validation waits and saves its successful result', async () => {
  const f = setup(); const validation = f.session.beginValidation(path, sha('base'));
  const handoff = f.run(); await Promise.resolve(); assert.equal(f.calls(), 0);
  f.edit('validated'); f.session.finishValidation(validation, 'validated');
  assert.equal((await handoff)?.files[0]?.hash, sha('validated'));
});
await test('failed validation cannot launch old draft', async () => {
  const f = setup(); const validation = f.session.beginValidation(path, sha('base'));
  const handoff = f.run(); await Promise.resolve(); f.session.finishValidation(validation, null);
  await assert.rejects(handoff, /VALIDATION/u); assert.equal(f.calls()+f.writes(), 0);
});
await test('typing during save stays dirty and prevents launch', async () => {
  const f = setup(); f.edit('selected'); const disk = deferred<{source:string;hash:string}>();
  const entered = deferred<void>();
  const handoff = f.run('save', (p, buffer) => f.session.save(p, buffer, () => { entered.resolve(); return disk.promise; }));
  await entered.promise; f.edit('later'); disk.resolve({source:'selected',hash:sha('selected')});
  await assert.rejects(handoff, /CHANGED/u); assert.equal(f.calls(), 0);
  assert.equal(f.session.getSnapshot().buffers[path]?.source, 'later');
  assert.equal(f.session.getSnapshot().buffers[path]?.savedSource, 'selected');
});
await test('external conflict does not write or launch', async () => {
  const f = setup(); f.edit('draft'); f.session.updateBuffers(current => ({...current,[path]:{...current[path]!,externalConflict:true}}));
  await assert.rejects(f.run(), /CHANGED|CONFLICT/u); assert.equal(f.calls()+f.writes(), 0);
});
await test('normalization requires the actual save receipt; newer edits still reject', async () => {
  for (const newer of [false, true]) {
    const f=setup();f.edit('selected');
    const save=async(p:string,buffer:Parameters<DocumentSession['save']>[1])=>{
      const ok=await f.session.save(p,buffer,async()=>{
        if(newer)f.edit('later');
        return {source:'normalized',hash:sha('normalized'),normalizedSource:'normalized'};
      });
      return ok ? {source:'normalized'} : false;
    };
    if(newer){await assert.rejects(f.run('save',save),/CHANGED/u);assert.equal(f.session.getSnapshot().buffers[path]?.source,'later');assert.equal(f.calls(),0);}
    else assert.equal((await f.run('save',save))?.files[0]?.hash,sha('normalized'));
  }
});
await test('save failure is propagated; no dispatch', async () => {
  const f = setup(); f.edit('draft'); await assert.rejects(f.run('save', async () => { throw Error('DISK_FAILURE'); }), /DISK_FAILURE/u);
  assert.equal(f.calls(), 0);
});
await test('rejected save is not success', async () => {
  const f = setup(); f.edit('draft'); await assert.rejects(f.run('save', async () => false), /SAVE_REJECTED/u); assert.equal(f.calls(), 0);
});
await test('closed/reopened generation rejects old receipt', async () => {
  const f = setup(); f.edit('draft'); const disk = deferred<{source:string;hash:string}>(), entered=deferred<void>();
  const handoff = f.run('save',(p,buffer)=>f.session.save(p,buffer,()=>{entered.resolve();return disk.promise;}));
  await entered.promise; f.session.close([path],()=>true); disk.resolve({source:'draft',hash:sha('draft')});
  await assert.rejects(handoff,/SAVE_REJECTED|CANCELLED/u); assert.equal(f.calls(),0); assert.equal(f.session.getSnapshot().buffers[path],undefined);
});
await test('cancel waiting validation is immediate', async () => {
  const f=setup(); f.session.beginValidation(path,sha('base')); const promise=f.run(); await Promise.resolve();f.owner.cancel();
  await assert.rejects(promise,/CANCELLED/u);assert.equal(f.calls(),0);
});
await test('bounded timeout and duplicate operation reject', async () => {
  const f=setup();f.session.beginValidation(path,sha('base')); const promise=f.run();
  await assert.rejects(f.run(),/BUSY/u);
  await assert.rejects(f.session.waitForIdle(new AbortController().signal,5),/TIMEOUT/u);
  f.owner.cancel();await assert.rejects(promise,/CANCELLED/u);
});

const root=join(out,'project');mkdirSync(join(root,'scripts'),{recursive:true});writeFileSync(join(root,path),'saved');
const source:SourceHandoff={version:'studio-source-handoff/1',projectRoot:root,files:[{path,hash:sha('saved')}]};
await test('real file guard binds saved bytes',()=>{verifySourceHandoff(root,source);});
await test('real file guard rejects mutation and wrong project',()=>{
  assert.throws(()=>verifySourceHandoff(root,{...source,projectRoot:root+'-other'}),/项目已切换/u);
  writeFileSync(join(root,path),'changed');assert.throws(()=>verifySourceHandoff(root,source),/已保存版本发生变化/u);
});
await test('invalid, duplicate, traversal and oversized guards rejected',()=>{
  for(const files of [[{path:'../secret',hash:sha('x')}],[...source.files,...source.files],Array(257).fill(source.files[0]),[{path,hash:'x'}]])
    assert.throws(()=>validateSourceHandoff({...source,files}),/ARGUMENT/u);
  assert.throws(()=>validateSourceHandoff({...source,version:'unknown'}),/ARGUMENT/u);
  validatePreviewArguments('player.preview.start',{});
  assert.throws(()=>validatePreviewArguments('player.preview.pause',{source}));
});
await test('ordinary preview rejects stale source before process start',async()=>{
  const service=new NativePreviewService({projectRoot:root,executable:'unavailable-test-executable'});
  await assert.rejects(service.execute('player.preview.start',{source}),e=>(e as {code?:string}).code==='SOURCE_HANDOFF_STALE');
  assert.equal(service.snapshot().processRetired,true);await service.dispose();
});
await test('ordinary build rejects stale source before toolchain/output',async()=>{
  const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:'unavailable-test-executable',engineVersion:'test'});
  for(const profile of ['development','release'] as const)
    await assert.rejects(service.build(profile,source),e=>(e as {code?:string}).code==='SOURCE_HANDOFF_STALE');
});

const report={status:'PASS',passed,groups:passed.length,limits:'Unit and real filesystem/preflight coverage; ordinary successful game and Electron paths recorded separately.'};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,groups:passed.length,out}));
