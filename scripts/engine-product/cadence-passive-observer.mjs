import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
/** Same scalar256RAF hooks; no browser Tracing domain or GPU queries. */
export function createCadenceBrowserTrace(_cdp,evaluate,out){
 return{
  async start(){await evaluate('window.__n08Cadence.begin()');},
  async stop(){
   const scalar=await evaluate('window.__n08Cadence.report()');assert.equal(scalar.status,'CAPTURED');assert.equal(scalar.frames,256);assert.equal(scalar.overflow,0);
   const result={status:'SEALED',scalar,browserTrace:'NOT_ENABLED',gpuQueries:'NOT_ENABLED',scope:'Passive existing256RAF/fencecalls only; separatewindow,notpairedinterferenceproof.'};
   writeFileSync(join(out,'cadence-passive-result.json'),JSON.stringify(result,null,2));return result;
  },
 };
}
