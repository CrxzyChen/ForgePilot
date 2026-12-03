import assert from 'node:assert/strict';
import ledger from '../../docs/design/R13-R14-RUST-IGNORE-LEDGER-ADDENDUM.json' with {type:'json'};
import {hashFile,readJson} from './evidence.ts';

export type IgnoredRustCase={name:string;target:string;status:string};
const id=(row:IgnoredRustCase)=>row.target+'::'+row.name;
/** Exact current identity audit, not an exclusion from global regression. */
export function verifyR13R14IgnoreLedger(current:readonly IgnoredRustCase[]){
  assert.equal(hashFile(ledger.baseline.path),ledger.baseline.sha256);
  assert.deepEqual(readJson<{ignored:IgnoredRustCase[]}>(ledger.baseline.path).ignored,ledger.historical);
  assert.equal(ledger.historical.length,104);assert.equal(ledger.added.length,8);
  const expected=[...ledger.historical,...ledger.added];
  assert.equal(new Set(expected.map(id)).size,112);
  assert.equal(new Set(current.map(id)).size,current.length,'Duplicate ignored Rust identity');
  const sorted=(rows:readonly IgnoredRustCase[])=>[...rows].sort((a,b)=>id(a).localeCompare(id(b)));
  assert.deepEqual(sorted(current),sorted(expected),'Current ignored Rust identities/reasons differ from exact frozen104+8 ledger');
  const historicalIds=new Set(ledger.historical.map(id));
  return {historical:current.filter(row=>historicalIds.has(id(row))),added:current.filter(row=>!historicalIds.has(id(row))),all:current,qualification:'ALL_112_IGNORED_UNACCEPTED'};
}
