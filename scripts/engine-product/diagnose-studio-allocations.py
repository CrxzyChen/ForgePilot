"""Current 39-cycle owner attribution; never a numeric qualification run."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
WRAPPER = ROOT / 'scripts/engine/run-r16-memory-lifecycle.py'
CONTRACT = ROOT / 'docs/development/contracts/N08-MEMORY-ATTRIBUTION.md'
spec = importlib.util.spec_from_file_location('memory_collection', WRAPPER)
collection = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collection)
out = Path(tempfile.mkdtemp(prefix='allocation-prepared-', dir=ROOT/'artifacts/engine-product/N08'))
generated, manifest = out/'collector.ts', out/'method.json'
source, edits = collection.specialize(collection.ORIGINAL.read_text(encoding='utf8'), manifest, generated)


def replace(before, after, count=1):
    global source
    assert source.count(before) == count, (before[:100], source.count(before))
    source = source.replace(before, after)
    edits.append({'original':before,'replacement':after,'occurrences':count})


replace('"R16",\n  "r16-game-ui-audio/1",', '"N08",\n  "engine-memory-attribution/1",')
replace('"memory-amendment-workbench-repetition-" + repetition', '"studio-allocation-attribution-" + repetition')
replace('"MEMORY_AMENDMENT_COLLECTION_NOT_QUALIFICATION"', '"ALLOCATION_ATTRIBUTION_DIAGNOSTIC_NOT_QUALIFICATION"')
replace('r16-memory-amendment-workbench', 'n08-studio-allocation-attribution', 2)
replace("import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';", "import assert from 'node:assert/strict';import {writeFileSync,appendFileSync} from 'node:fs';import {Session} from 'node:inspector';")
replace('const inputs = [', 'const inputs = [\n'+''.join(json.dumps(str(p))+',\n' for p in [Path(__file__).resolve(), CONTRACT]))
start = r'''
const rendererCommand=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
const mainInspector=new Session();mainInspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>mainInspector.post(method,params,(error,result)=>error?no(error):yes(result)));
const sampling={samplingInterval:65536,stackDepth:32,includeObjectsCollectedByMajorGC:false,includeObjectsCollectedByMinorGC:false};
await rendererCommand('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
write('diagnostic-start',{sampling,renderer:await rendererCommand('HeapProfiler.startSampling',sampling),main:await mainCommand('HeapProfiler.startSampling',sampling),forcedGc:false});
async function diagnosticBoundary(cycle){
 const record={cycle,renderer:await rendererCommand('Runtime.getHeapUsage'),dom:await rendererCommand('Memory.getDOMCounters'),main:process.memoryUsage(),metrics:app.getAppMetrics()};
 write('diagnostic-heap-'+cycle,record);
 if([8,18,28,38].includes(cycle)){
  for(const [name,command] of [['renderer',rendererCommand],['main',mainCommand]]){
   const started=performance.now(),reply=await command('HeapProfiler.getSamplingProfile');
   assert(reply.profile.head&&Array.isArray(reply.profile.samples));write('diagnostic-'+name+'-profile-'+cycle,{cycle,started,completed:performance.now(),reply});
  }
 }
 if([8,38].includes(cycle)){
  const result=await rendererCommand('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});
  write('diagnostic-dump-'+cycle,{cycle,result,metrics:app.getAppMetrics()});assert.equal(result.success,true,'Native memory dump unavailable');
 }
 if(cycle===38){
  write('diagnostic-sampling-stop',{renderer:await rendererCommand('HeapProfiler.stopSampling'),main:await mainCommand('HeapProfiler.stopSampling')});mainInspector.disconnect();
  let listener;
  const completed=new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('TRACE_COMPLETION_TIMEOUT')),15000);listener=(_e,method,params)=>{if(method==='Tracing.tracingComplete'){clearTimeout(timer);yes(params);}};win.webContents.debugger.on('message',listener);});
  try{
   await rendererCommand('Tracing.end');const result=await completed;assert(result.stream&&!result.dataLossOccurred,'Trace missing or truncated');
   const path=out+'/diagnostic-native-memory-trace.json';writeFileSync(path,'');let bytes=0;
   try{for(;;){const part=await rendererCommand('IO.read',{handle:result.stream,size:1048576}),data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=128*1024*1024,'TRACE_SIZE_LIMIT');appendFileSync(path,data);if(part.eof)break;}}finally{await rendererCommand('IO.close',{handle:result.stream});}
   write('diagnostic-trace-result',{status:'SEALED',bytes,result,forcedGc:false,qualification:'NOT_RUN'});
  }finally{win.webContents.debugger.off('message',listener);}
 }
}
for(let cycle=0;cycle<39;cycle++){
'''
replace('for(let cycle=0;cycle<39;cycle++){', start)
replace("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);await diagnosticBoundary(cycle);console.log")
replace('name === "cycles.json" ||', 'name.startsWith("diagnostic-") || name === "cycles.json" ||')
replace('        assert.equal(result.cycles, 39);', '''        assert.equal(result.cycles, 39);
        for (const cycle of [8,18,28,38]) for(const kind of ['main','renderer'])
          assert(existsSync(join(out, 'diagnostic-'+kind+'-profile-'+cycle+'.json')));
        const trace = JSON.parse(readFileSync(join(out, 'diagnostic-trace-result.json'), 'utf8'));
        assert.equal(trace.status, 'SEALED'); assert.equal(trace.forcedGc, false);''')
generated.write_text(source,encoding='utf8')
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
record={'identity':collection.IDENTITY,'contractSha256':sha(collection.CONTRACT),'repetition':1,'warmupCycles':9,'measuredCycles':30,
        'qualification':'NOT_RUN','diagnostic':'engine-memory-attribution/1','generatedSha256':sha(generated),'originalSha256':sha(collection.ORIGINAL),
        'hashes':{str(p):sha(p) for p in [Path(__file__),WRAPPER,CONTRACT,collection.ORIGINAL,collection.EVALUATOR,collection.CONTRACT]},'patches':edits}
manifest.write_text(json.dumps(record,indent=2)+'\n',encoding='utf8')
command=['node',str(generated),'1',str(Path(sys.argv[1]).resolve())]
print(json.dumps({'output':str(out),'command':command,'qualification':'NOT_RUN'}),flush=True)
child=subprocess.Popen(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'process.log').open('w',encoding='utf8') as log:
    for line in child.stdout:
        log.write(line);log.flush();print(line,end='',flush=True)
code=child.wait()
changed=[p for p,h in record['hashes'].items() if sha(p)!=h]
(out/'result.json').write_text(json.dumps({'status':'FAIL' if code or changed else 'COLLECTED_DIAGNOSTIC_ONLY','exit':code,'changedInputs':changed,'method':str(manifest),'qualification':'NOT_RUN'},indent=2)+'\n',encoding='utf8')
sys.exit(code or bool(changed))
