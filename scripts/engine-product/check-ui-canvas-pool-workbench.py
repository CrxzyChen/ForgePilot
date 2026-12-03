"""Independently count actual product canvas contexts across ordinary lifetimes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/check-studio-observer-async-workbench.mjs'
source=original=base.read_text(encoding='utf8');edits=[]
out=Path(tempfile.mkdtemp(prefix='ui-canvas-pool-workbench-method-',dir=ROOT/'artifacts/engine-product/N08'))


def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))


for module in ['./studio-observer-async-io.mjs','../engine/evidence.ts','../engine/lifecycle-record-writes.ts']:
    change("from '"+module+"'",'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("'studio-observer-async-workbench', 'DELAYED","'ui-canvas-pool-workbench', 'DELAYED")
setup="""(()=>{
 const descriptor=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,'getContext');
 const known=new WeakMap(),records=[];let cycle=-1,requests=0,identityErrors=0;
 Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{...descriptor,value:function(...args){
  const context=Reflect.apply(descriptor.value,this,args);
  if(args[0]==='2d'&&this.classList.contains('native-ui2-pixels')){
   requests++;let record=known.get(this);
   if(!record){if(records.length>=256)throw Error('CANVAS_OBSERVER_CAPACITY');record={canvas:new WeakRef(this),context:new WeakRef(context),cycles:0};known.set(this,record);records.push(record);}
   if(record.context.deref()!==context)identityErrors++;record.cycles|=1<<cycle;
  }
  return context;
 }});
 window.canvasPoolProbe={begin(value){cycle=value;},snapshot(){return{requests,identityErrors,contexts:records.length,canvases:records.map(r=>{const c=r.canvas.deref();return{cycles:r.cycles,collected:!c,width:c?.width,height:c?.height,connected:c?.isConnected,attributes:c?.getAttributeNames()};})};},restore(){Object.defineProperty(HTMLCanvasElement.prototype,'getContext',descriptor);}};
})()"""
actor=[
 ('for(let cycle=0;cycle<3;cycle++){','await js('+json.dumps(setup)+');for(let cycle=0;cycle<3;cycle++){await js("window.canvasPoolProbe.begin("+cycle+")");'),
 ("const beforeCloseTree=await tree('before-close-'+cycle)","await write('canvas-pool-'+cycle+'-live',await js('window.canvasPoolProbe.snapshot()'));const beforeCloseTree=await tree('before-close-'+cycle)"),
 ("const afterCloseTree=await tree('after-close-'+cycle)","await write('canvas-pool-'+cycle+'-closed',await js('window.canvasPoolProbe.snapshot()'));const afterCloseTree=await tree('after-close-'+cycle)"),
 ('win?.destroy();app.exit(failure?1:0);',"await js('window.canvasPoolProbe?.restore()').catch(e=>errors.push(String(e)));win?.destroy();app.exit(failure?1:0);")
]
extra=''.join('change('+json.dumps(a)+','+json.dumps(b)+');\n' for a,b in actor)
change('assert.deepEqual(observerAssertions(source), observerAssertions(original));',extra+'assert.deepEqual(observerAssertions(source), observerAssertions(original));')
change("    const cycles = read(join(out, 'cycles.json'));","""    const cycles = read(join(out, 'cycles.json'));
    const poolRows=cycles.map(row=>({cycle:row.cycle,live:read(join(out,'canvas-pool-'+row.cycle+'-live.json')),closed:read(join(out,'canvas-pool-'+row.cycle+'-closed.json'))}));
    const first=poolRows[0].closed.contexts;assert(first>0&&first<=64);
    for(const row of poolRows){
      assert.equal(row.live.identityErrors,0);assert.equal(row.closed.identityErrors,0);
      assert.equal(row.live.contexts,first);assert.equal(row.closed.contexts,first);
      assert(row.closed.canvases.every(c=>c.collected||(!c.connected&&c.width===0&&c.height===0&&c.attributes.every(a=>a==='width'||a==='height'))));
    }
    assert(poolRows[2].closed.canvases.every(c=>c.cycles===7));
    writeFileSync(join(out,'canvas-pool-summary.json'),JSON.stringify({status:'OBSERVED_REUSE',poolRows,qualification:'NOT_RUN'},null,2));""")
change('originalAssertions: transformed.originalAssertions, ioRecords:','productCanvasContexts:first, originalAssertions: transformed.originalAssertions, ioRecords:')
inputs=[Path(__file__).resolve(),base,out/'method.json',ROOT/'docs/development/contracts/N08-UI-CANVAS-POOL.json']
change('const inputs = [process.argv[1],','const inputs = ['+','.join(json.dumps(str(p)) for p in inputs)+',process.argv[1],')
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
entry=out/'driver.mjs';entry.write_text(source,encoding='utf8')
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
(out/'method.json').write_text(json.dumps(dict(identity='ui-canvas-pool-workbench/1',original=str(base),originalSha256=sha(base),generatedSha256=sha(entry),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
run=subprocess.Popen(['node',str(entry),*sys.argv[1:]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN')),encoding='utf8');sys.exit(code)
