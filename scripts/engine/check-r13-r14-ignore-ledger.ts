import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import ledger from '../../docs/design/R13-R14-RUST-IGNORE-LEDGER-ADDENDUM.json' with {type:'json'};
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {verifyR13R14IgnoreLedger,type IgnoredRustCase} from './r13-r14-ignore-ledger.ts';
import {hashFile,runEngineGate} from './evidence.ts';
function assertions(path:string){
 const source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true),rows:Array<{actual:string;expected:string[];method:string}>=[];
 function visit(node:ts.Node){
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText(source)==='assert')rows.push({method:node.expression.name.text,actual:node.arguments[0]?.getText(source)??'',expected:node.arguments.slice(1).map(a=>a.getText(source))});
  ts.forEachChild(node,visit);
 }
 visit(source);return rows;
}
await runEngineGate('R13','r13-scene-persistence/1','current-ignore-ledger','EVIDENCE_IDENTITY_AUDIT_NOT_IGNORED_TEST_ACCEPTANCE',[
 {id:'full-current-rust-fingerprint-and-exact-historical-plus-added-ignored-identities',run(){
  const current=verifiedRustRegression();
  const partition=verifyR13R14IgnoreLedger(current.ignored);
  assert.equal(partition.historical.length,104);assert.equal(partition.added.length,8);assert.equal(partition.all.length,112);
  assert(partition.all.every(row=>row.status.startsWith('ignored')));
  return{report:current.report,historical:partition.historical,added:partition.added,globalIgnoredUnaccepted:partition.all,acceptedIgnored:0};
 }},
 {id:'reject-missing-added-unexpected-duplicate-reclassified-and-reason-changed-ignores',run(){
  const rows:IgnoredRustCase[]=[...ledger.historical,...ledger.added];
  const mutations:Array<(r:IgnoredRustCase[])=>void>=[r=>{r.pop();},r=>{r.shift();},r=>{r.push({...r[0]!});},r=>{r[r.length-1]!.name='unexpected::ignored';},r=>{r[0]!.status='ok';},r=>{r[0]!.status='ignored, changed reason';},r=>{r[0]!.target='other-target';}];
  for(const mutate of mutations){const bad=structuredClone(rows);mutate(bad);assert.throws(()=>verifyR13R14IgnoreLedger(bad));}
  const reordered=verifyR13R14IgnoreLedger([...rows].reverse());assert.equal(reordered.all.length,112);
  return{negativeCases:mutations.length,orderIndependentIdentity:true,noIgnoredReclassified:true};
 }},
 {id:'both-original-closing-assertion-identities-order-expected-values-and-budgets-retained',run(){
  const reports=[];
  for(const snapshot of ledger.snapshots){
   assert.equal(hashFile(snapshot.path),snapshot.sha256);
   const before=assertions(snapshot.path),after=assertions(snapshot.source);
   assert.deepEqual(after.map(({method,expected})=>({method,expected})),before.map(({method,expected})=>({method,expected})));
   const changes=after.flatMap((row,i)=>row.actual===before[i]!.actual?[]:[{before:before[i]!.actual,after:row.actual}]);
   assert.deepEqual(changes,[{before:'regression.ignored.length',after:'ignored.historical.length'}]);
   reports.push({source:snapshot.source,assertions:after.length,unchangedExpected104:true,allOtherActualExpressionsUnchanged:true});
  }
  return reports;
 }}
],['scripts/engine/check-r13-r14-ignore-ledger.ts','scripts/engine/r13-r14-ignore-ledger.ts',
 'docs/design/R13-R14-RUST-IGNORE-LEDGER-ADDENDUM.json',ledger.baseline.path,ledger.current.path,
 ...ledger.snapshots.flatMap(row=>[row.source,row.path])]);
