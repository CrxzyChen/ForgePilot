import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { validateChangeSetFileReview } from './changeset-file-review.ts';
import { isImportedModelSourceReviewPath } from '../../contracts/changeset-resource-review.ts';
import type { ChangeSetFileReview, StudioChangeSet } from '../../contracts/commands/changesets.ts';
function fixture(text: string, path='models/full.model.json', authoring?: string) {
  const hash=createHash('sha256').update(text).digest('hex');
  const base={id:'changeset:test',proposalHash:'a'.repeat(64),path,offset:0,offsetUnit:'utf16',nextOffset:null};
  const review={...base,before:{...base,side:'before',fileHash:null,exists:false,text:null,total:0},after:{...base,side:'after',fileHash:hash,exists:true,text,total:text.length,...(authoring?{authoring}:{})}} as ChangeSetFileReview;
  const change={id:base.id,proposalHash:base.proposalHash,files:[{path,beforeHash:null,afterHash:hash}]} as StudioChangeSet;
  return {change,path,review};
}
async function check(f:ReturnType<typeof fixture>,signal=new AbortController().signal){return validateChangeSetFileReview(f.change,f.path,f.review,signal);}
await test('full typed model review retains byte/hash completeness while ordinary text stays bounded',async()=>{
  const text='x'.repeat(32*1024*1024+1);
  await assert.rejects(check(fixture(text)),/完整取得/);
  assert.equal((await check(fixture(text,undefined,'model-source/1.2.0'))).after,text);
  await assert.rejects(check(fixture(text,'scripts/source.ts','model-source/1.2.0')),/未知/);
  await assert.rejects(check(fixture('small',undefined,'model-source/9')),/未知/);
  const wrong=fixture('original');wrong.review.after.text='mutation';await assert.rejects(check(wrong),/校验失败/);
  const truncated=fixture('original');truncated.review.after.nextOffset=8;await assert.rejects(check(truncated),/不完整/);
  await assert.rejects(check(fixture('original'),AbortSignal.abort()));
});
await test('animation snapshots acquire authoring review only at their exact owned path',()=>{
  assert(isImportedModelSourceReviewPath('models/imports/animation-'+ 'a'.repeat(32)+'/source.glb'));
  for(const path of ['assets/models/source.glb','models/imports/animation-'+ 'a'.repeat(31)+'/source.glb','models/imports/animation-'+ 'a'.repeat(32)+'/../source.glb'])assert(!isImportedModelSourceReviewPath(path));
});
