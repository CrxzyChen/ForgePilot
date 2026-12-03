"""Preflight installed native GPU sampling with the existing bounded collector."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import sys

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
original_path = ROOT/'scripts/engine-product/check-studio-native-memory-attribution.mjs'
source = original = original_path.read_text(encoding='utf8'); edits = []
out = Path(tempfile.mkdtemp(prefix='gpu-native-heap-preflight-method-',dir=ROOT/'artifacts/engine-product/N08'))

def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))

for module in ['../engine/evidence.ts','./studio-native-memory-attribution.mjs']:
    change("from '"+module+"'",'from '+json.dumps((original_path.parent/module).resolve().as_uri()))
change("resolve('artifacts/engine-product/N08/studio-native-memory-preflight-')","resolve('artifacts/engine-product/N08/studio-gpu-native-heap-preflight-')")
change("import {app,BrowserWindow} from 'electron';","import {app,BrowserWindow,contentTracing} from 'electron';")
change(' win=new BrowserWindow(', " await contentTracing.enableHeapProfiling({mode:'gpu',samplingRate:65536,stackMode:'native-with-thread-names'});\n win=new BrowserWindow(")
change("'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY'","'GPU_HEAP_OBSERVER_PREFLIGHT_ONLY'")
change("'studio-native-memory-attribution', 'GPU_HEAP", "'studio-gpu-native-heap', 'GPU_HEAP")
change('const trace = JSON.parse(bytes), events = trace.traceEvents.filter(e => e.args?.dumps?.allocators);', 'const trace = JSON.parse(bytes), events = trace.traceEvents.filter(e => e.args?.dumps?.allocators && !e.args.dumps.heaps_v2);')
change("      for (const role of ['Browser', 'Tab', 'GPU']) {", """      const gpu=row.metrics.find(m=>m.type==='GPU');assert(gpu);
      const heapEvents=trace.traceEvents.filter(e=>e.pid===gpu.pid&&e.args?.dumps?.heaps_v2);
      assert.equal(heapEvents.length,1,'GPU_NATIVE_HEAP_MISSING');
      assert.equal(heapEvents[0].id,row.dump.dumpGuid,'GPU_NATIVE_HEAP_REQUEST_GUID');
      const data=heapEvents[0].args.dumps,heap=data.heaps_v2;
      assert.equal(heap.version,1);assert(data.process_mmaps?.vm_regions?.length>0);
      assert(heap.maps?.strings?.length>0&&heap.maps?.nodes?.length>0);
      assert(Object.values(heap.allocators).some(a=>a.counts?.length>0),'GPU_NATIVE_ALLOCATION_ROWS_MISSING');
      for (const role of ['Browser', 'Tab', 'GPU']) {""")
change("return { output: out, dumps: 9, sealedFiles: 9, qualification: 'NOT_RUN' };", "return { output: out, dumps: 9, sealedFiles: 9, gpuHeapDumps:9, options:{mode:'gpu',samplingRate:65536,stackMode:'native-with-thread-names'}, qualification: 'NOT_RUN' };")
change('N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json','N08-GPU-NATIVE-HEAP-ATTRIBUTION.json')
change('], [process.argv[1], helper,','], ['+','.join(json.dumps(str(p)) for p in [Path(__file__).resolve(),original_path,out/'method.json'])+',process.argv[1], helper,')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.mjs';entry.write_text(source,encoding='utf8',newline='\n')
(out/'method.json').write_text(json.dumps(dict(identity='gpu-native-heap-preflight-specialization/1',original=str(original_path),originalSha256=sha(original_path),generated=str(entry),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.run(['node',str(entry)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)));sys.exit(run.returncode)
