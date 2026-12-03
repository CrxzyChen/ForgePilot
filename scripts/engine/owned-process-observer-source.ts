/** Generated Electron probe fragment. Requires assert, execFile, write and
 * performance in scope. Failed observations are data, never RSS candidates. */
export function ownedProcessObserverSource(observer: string): string {
  return `
const processObservations=[];let rootBirth;
const tree=async(label='unlabelled')=>{
 const observation=processObservations.length,attempts=[];processObservations.push({observation,label,attempts});
 for(let attempt=0;attempt<3;attempt++){
  const args=['-X','utf8',${JSON.stringify(observer)},String(process.pid),...(rootBirth?[rootBirth]:[])],startedAt=performance.now();
  const r=await new Promise(resolve=>execFile('python',args,{windowsHide:true,timeout:15000,encoding:'utf8'},(error,stdout,stderr)=>resolve({exit:error?.code??0,error:error?.message??null,killed:error?.killed??false,stdout,stderr})));
  const sample={attempt,args,startedAt,completedAt:performance.now(),...r};attempts.push(sample);write('process-observations',processObservations);
  if(!r.error){
   const value=JSON.parse(r.stdout);assert.equal(value.status,'MEASURED');assert.equal(value.version,'owned-process-tree/2');
   rootBirth??=value.rootBirth;assert.equal(value.rootBirth,rootBirth);return value;
  }
  if(attempt<2)await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw Error('OWNED_PROCESS_OBSERVATION_UNAVAILABLE:'+label);
};
`;
}
