"""Attribute native GPU allocations without changing the failed workload."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path=ROOT/'scripts/engine-product/diagnose-studio-gpu-allocations.mjs'
source=original=original_path.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='gpu-native-heap-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))

for module in ['./studio-observer-async-io.mjs','../engine/evidence.ts','../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'",'from '+json.dumps((original_path.parent/module).resolve().as_uri()))
change('N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json','N08-GPU-NATIVE-HEAP-ATTRIBUTION.json')
change("preflight.scope, 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY'","preflight.scope, 'GPU_HEAP_OBSERVER_PREFLIGHT_ONLY'")
change("assert.equal(preflight.cases[0].details.dumps, 9);", "assert.equal(preflight.cases[0].details.dumps, 9);assert.equal(preflight.cases[0].details.gpuHeapDumps,9);assert.deepEqual(preflight.cases[0].details.options,contract.options);")
change('assert.equal(matrix.windows.length, 2)','assert.equal(matrix.windows.length, 1)')
change('matrix.windows[1].numeric.status','matrix.windows[0].numeric.status')
change('assert.deepEqual(matrix.notRunRepetitions, [3])','assert.deepEqual(matrix.notRunRepetitions, [2, 3])')
change('const failed = matrix.windows[1].collected.directory;','const failed = matrix.windows[0].collected.directory;')
change("resolve('artifacts/engine-product/N08/studio-gpu-attribution-')","resolve('artifacts/engine-product/N08/studio-gpu-native-heap-')")
change("from 'node:fs';import {startStudioNativeMemoryAttribution}","from 'node:fs';import {contentTracing} from 'electron';import {startStudioNativeMemoryAttribution}")
change("'attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<39;cycle++){'", "'await contentTracing.enableHeapProfiling('+JSON.stringify(contract.options)+');attribution=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());for(let cycle=0;cycle<39;cycle++){'")
change('const valid = !timedOut',"""let heapFailure;const heapCoverage=[];
try {
 assert.equal(attribution?.rows.length,9);
 for(const row of attribution.rows){
  const gpu=row.metrics.find(m=>m.type==='GPU');assert(gpu);
  const trace=read(join(out,'native-memory-'+row.cycle+'-trace.json'));
  const heaps=trace.traceEvents.filter(e=>e.pid===gpu.pid&&e.args?.dumps?.heaps_v2);
  assert.equal(heaps.length,1);assert.equal(heaps[0].id,row.dump.dumpGuid);
  const data=heaps[0].args.dumps,heap=data.heaps_v2;
  assert.equal(heap.version,1);assert(data.process_mmaps?.vm_regions?.length>0);
  assert(heap.maps?.strings?.length>0&&heap.maps?.nodes?.length>0);
  const rows=Object.values(heap.allocators).reduce((n,a)=>n+(a.counts?.length??0),0);assert(rows>0);
  const ordinary=trace.traceEvents.filter(e=>e.args?.dumps?.allocators&&!e.args.dumps.heaps_v2);
  assert.equal(new Set(ordinary.map(e=>JSON.stringify([e.ts,e.id]))).size,1);
  for(const role of ['Browser','Tab','GPU'])assert(ordinary.some(e=>e.pid===row.metrics.find(m=>m.type===role)?.pid));
  heapCoverage.push({cycle:row.cycle,pid:gpu.pid,requestedGuid:row.dump.dumpGuid,heapGuid:heaps[0].id,allocationRows:rows,moduleCount:data.process_mmaps.vm_regions.length});
 }
}catch(error){heapFailure=String(error.stack??error);}
const valid = !heapFailure && !timedOut""")
change('baseline: matrixPath, exit, timedOut,','baseline: matrixPath, heapOptions:contract.options, heapCoverage, heapFailure, exit, timedOut,')
change('for (const p of [process.argv[1],','for (const p of ['+','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',process.argv[1],')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.mjs';entry.write_text(source,encoding='utf8',newline='\n')
(out/'method.json').write_text(json.dumps(dict(identity='gpu-native-heap-specialization/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen(['node',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8');sys.exit(code)
