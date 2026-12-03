import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,statSync,utimesSync,unlinkSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import ts from 'typescript';
import {CheckedEvidenceDigests} from './checked-evidence-digests.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/ENGINE-PLANNING-EVIDENCE-DIGEST-CONTRACT.json' with {type:'json'};
assert.equal(hashFile(contract.baseline),contract.baselineSha256);
mkdirSync('artifacts/engine-functional/planning-digest-tests',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/planning-digest-tests/run-'));
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
function assertions(path:string){
 const source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true),rows:Array<{method:string;actual:string;expected:string[]}> = [];
 function visit(node:ts.Node){
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText(source)==='assert')
   rows.push({method:node.expression.name.text,actual:node.arguments[0]?.getText(source)??'',expected:node.arguments.slice(1).map(a=>a.getText(source))});
  ts.forEachChild(node,visit);
 }
 visit(source);return rows;
}
await runEngineGate('R11','r11-runtime-foundation/1','planning-digests','EVIDENCE_VALIDATION_NOT_ENGINE_PERFORMANCE',[
 {id:'same-path-repeated-expected-hash-checks-use-one-read-then-full-completion-rehash',run(){
  const a=join(out,'first.txt'),b=join(out,'distinct.txt');writeFileSync(a,'first');writeFileSync(b,'first');
  const digests=new CheckedEvidenceDigests();
  for(let i=0;i<100;i++)assert.equal(digests.hash(i%2?a:relative(process.cwd(),a)),hash('first'));
  assert.equal(digests.hash(b),hash('first'));
  assert.deepEqual(digests.work,{requests:101,uniqueFiles:2,hashReads:2,bytesRead:10});
  assert.throws(()=>assert.equal(digests.hash(a),hash('wrong')));
  digests.verifyUnchanged();assert.equal(digests.work.hashReads,4);
  return{work:digests.work,distinctSnapshotPathsNotConflated:true,eachExpectedHashStillCompared:true};
 }},
 {id:'same-size-restored-timestamp-edits-deletions-and-new-invocations-never-reuse-stale-bytes',run(){
  const path=join(out,'changed.txt');writeFileSync(path,'first');const before=statSync(path),digests=new CheckedEvidenceDigests();
  assert.equal(digests.hash(path),hash('first'));writeFileSync(path,'other');utimesSync(path,before.atime,before.mtime);
  assert.equal(statSync(path).size,before.size);
  assert.throws(()=>digests.verifyUnchanged(),/Evidence changed during validation/);
  const next=new CheckedEvidenceDigests();assert.equal(next.hash(path),hash('other'));next.verifyUnchanged();
  const removed=join(out,'removed.txt');writeFileSync(removed,'owned');const deleted=new CheckedEvidenceDigests();deleted.hash(removed);unlinkSync(removed);
  assert.throws(()=>deleted.verifyUnchanged(),/ENOENT/);
  assert.throws(()=>new CheckedEvidenceDigests().hash(removed),/ENOENT/);
  return{sameSizeMutationRejected:true,deletedFileRejected:true,missingFileRejected:true,invocationsIndependent:true};
 }},
 {id:'all-original-planning-assertion-methods-order-expected-arguments-and-negative-cases-preserved',run(){
  const before=assertions(contract.baseline),after=assertions(contract.source);
  assert.deepEqual(after.map(({method,expected})=>({method,expected})),before.map(({method,expected})=>({method,expected})));
  const changed=after.flatMap((r,i)=>r.actual===before[i].actual?[]:[{before:before[i].actual,after:r.actual}]);
  assert.equal(changed.length,2);assert(changed.every(r=>r.before.startsWith("createHash('sha256')")&&r.after.startsWith('evidenceDigests.hash(')));
  assert.equal(after.filter(r=>r.method==='throws').length,before.filter(r=>r.method==='throws').length);
  return{originalAssertions:before.length,digestArgumentReplacements:2,allExpectedValuesMessagesAndOrderPreserved:true};
 }}
],['scripts/engine/checked-evidence-digests.ts','scripts/engine/check-planning-evidence-digests.ts',contract.source,contract.baseline,
 'docs/design/ENGINE-PLANNING-EVIDENCE-DIGEST-CONTRACT.json']);
