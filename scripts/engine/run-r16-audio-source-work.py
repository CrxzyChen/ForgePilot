"""Build an owned source-equivalent observer and prepare the unchanged journey."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import traceback
from importlib.util import spec_from_file_location,module_from_spec

ROOT=Path(__file__).resolve().parents[2]
spec=spec_from_file_location('prepare',ROOT/'scripts/engine/prepare-r16-audio-source-work.py')
prepare=module_from_spec(spec);spec.loader.exec_module(prepare)
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def admitted(p):
    r=read(p);assert r['status']=='PASS' and not r.get('changedInputs') and not r.get('skips')
    for field in ['hashes','artifactHashes']:
        for path,h in r.get(field,{}).items():assert sha(path)==h,path
    return r

def build(method_path,regression_path,controls_path):
    method=read(method_path);out=Path(method_path).resolve().parent
    original=admitted(regression_path);controls=admitted(controls_path)
    assert len(original['cases'])==11 and all(c['status']=='PASS' for c in original['cases'])
    assert len(controls['cases'])==8 and all(c['status']=='PASS' for c in controls['cases'])
    observers=[]
    for path in original['artifactHashes']:
        if Path(path).name.startswith('observer-'):
            r=read(path);assert not r['overflow'] and not r['errors'];observers.append(path)
    assert len(observers)==11
    hashes={**method['hashes'],**method['generatedHashes'],**controls['hashes'],**original['hashes']}
    for p in [method_path,regression_path,controls_path,Path(__file__).resolve()]:hashes[str(p)]=sha(p)
    target=(out/'app/dist/electron').resolve()
    assert target.is_relative_to(out) and target.is_relative_to(ROOT/'artifacts')
    command=['node',str(out/'build-measured.mjs')]
    env=dict(os.environ,AIGAME_STUDIO_BUILD_OUTPUT=str(target))
    result=dict(identity='r16-audio-source-work-build/1',status='FAIL',qualification='NOT_RUN',hashes=hashes,
        cases=[],changedInputs=[],skips=[],productChange=False)
    try:
        run=subprocess.run(command,cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
            encoding='utf8',errors='replace',timeout=240,creationflags=subprocess.CREATE_NO_WINDOW)
        (out/'build-output.log').write_text(run.stdout,encoding='utf8')
        write(out/'build-command.json',dict(command=command,exit=run.returncode,output=str(target),versions=subprocess.check_output(['node','--version'],text=True).strip()))
        assert run.returncode==0,run.stdout[-3000:]
        assert (target/'main/main.js').is_file() and (target/'renderer/index.html').is_file()
        result['changedInputs']=[p for p,h in hashes.items() if sha(p)!=h]
        assert not result['changedInputs']
        result['cases']=[dict(id='isolated-source-equivalent-build-after-original11-and8-controls',status='PASS',
            details=dict(receipt=str(out/'build-command.json'),output=str(target),regression=regression_path,controls=controls_path))]
        result['artifactHashes']={str(p):sha(p) for p in target.rglob('*') if p.is_file()}
        for p in [out/'build-command.json',out/'build-output.log']:result['artifactHashes'][str(p)]=sha(p)
        result['status']='PASS'
    except Exception:result['error']=traceback.format_exc()
    write(out/'build-receipt.json',result)
    print(json.dumps(dict(status=result['status'],path=str(out/'build-receipt.json'),artifacts=len(result.get('artifactHashes',{})))),flush=True)
    return result['status']=='PASS'

def capture(method_path):
    out=Path(method_path).resolve().parent
    admitted(out/'build-receipt.json')
    original=ROOT/'scripts/engine/r16-studio-audio-precommit-probe.mjs'
    code,imports=prepare.relocate(original.read_text(encoding='utf8'),original)
    patches=[]
    def edit(old,new):
        nonlocal code
        assert code.count(old)==1,(old,code.count(old));code=code.replace(old,new)
        patches.append(dict(original=old,replacement=new))
    edit("import { app } from 'electron';","import { app, ipcMain } from 'electron';")
    edit('  clockBridges: [],','  clockBridges: [],\n  addressedInputs: [],')
    anchor='const js = (code) => win.webContents.executeJavaScript(code);'
    wrapper="""const originalHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => originalHandle(channel, function(event,...args) {
  if(channel!=='studio:workspace:runtime-input') return Reflect.apply(listener,this,[event,...args]);
  const row={channel,args,before:clock()}; report.addressedInputs.push(row);
  try { const value=Reflect.apply(listener,this,[event,...args]);
    if(value && typeof value.then==='function') value.then(reply=>{row.reply=reply;row.after=clock()},error=>{row.error=String(error);row.after=clock()});
    else {row.reply=value;row.after=clock()}; return value;
  } catch(error) {row.error=String(error);row.after=clock();throw error;}
});
"""
    edit(anchor,wrapper+anchor)
    anchor="    await wait('window.__journey.inspect().starts===32');"
    inserted="""    await wait('window.__journey.inspect().lastTick>=1 && globalThis.__r16AudioSourceWork.inspect().events.at(-1)?.work.decodeLanes===1');
    report.pendingInput = await js(`(async()=>{
      const state=window.__journey.inspect(),p=state.publications.at(-1);
      const before={atMs:performance.now(),tick:state.lastTick,work:globalThis.__r16AudioSourceWork.inspect().events.at(-1).work};
      const expected={projectRoot:${JSON.stringify(root)},sessionId:p.session,generation:p.generation};
      const input={action:'ui:activate',value:1,source:'automation'};
      const reply=await window.aiGameStudio.workspace.runtimeInput(input,expected);
      const after={atMs:performance.now(),tick:window.__journey.inspect().lastTick,work:globalThis.__r16AudioSourceWork.inspect().events.at(-1).work};
      return{input,expected,before,after,reply,physicalOsInput:false,scope:'Actual renderer normal gameplay input IPC during cold audio I/O; no DOM/physical keyboard claim'};
    })()`);
    assert(report.pendingInput.reply.ok,JSON.stringify(report.pendingInput));
"""
    edit(anchor,inserted+anchor)
    edit("    report.final = await js('window.__journey.inspect()');",
         "    report.final = await js('window.__journey.inspect()');\n    report.sourceWork = await js('globalThis.__r16AudioSourceWork.inspect()');\n    assert(!report.sourceWork.overflow && report.sourceWork.errors.length===0);")
    (out/'probe.mjs').write_text(code,encoding='utf8')
    gate_original=ROOT/'scripts/engine/check-r16-studio-audio-precommit.ts'
    gate,gate_imports=prepare.relocate(gate_original.read_text(encoding='utf8'),gate_original)
    gate_patches=[]
    def replace(old,new,count=1):
        nonlocal gate
        assert gate.count(old)==count,(old,gate.count(old));gate=gate.replace(old,new)
        gate_patches.append(dict(original=old,replacement=new,occurrences=count))
    replace('r16-studio-audio-precommit','r16-studio-audio-source-work',2)
    replace("'studio-audio-precommit-capture'","'studio-audio-source-work-capture'")
    replace("resolve('scripts/engine/r16-studio-audio-precommit-probe.mjs')",json.dumps(str(out/'probe.mjs')))
    replace('      process.argv[1]!,','      process.argv[1]!,\n'+''.join('      '+json.dumps(str(p))+',\n' for p in [method_path,Path(__file__).resolve(),out/'capture-method.json',original,gate_original]))
    (out/'capture.ts').write_text(gate,encoding='utf8')
    write(out/'capture-method.json',dict(status='FROZEN_BEFORE_CAPTURE',original=str(original),originalSha256=sha(original),
        originalGate=str(gate_original),originalGateSha256=sha(gate_original),probePatches=patches,imports=imports,gatePatches=gate_patches,gateImports=gate_imports,
        generatedHashes={str(p):sha(p) for p in [out/'probe.mjs',out/'capture.ts']},
        inputScope='Actual normal renderer runtimeInput API with actual project/session/generation; not physical keyboard.',
        originalJourneyUnchanged=True,criteriaChanged=False,qualification='NOT_RUN'))
    print(json.dumps(dict(status='PREPARED_NOT_EXECUTED',gate=str(out/'capture.ts'),build=str(out/'build-receipt.json'))))
    return True

if __name__=='__main__':
    ok=build(*sys.argv[2:]) if sys.argv[1]=='build' else capture(*sys.argv[2:])
    raise SystemExit(0 if ok else 1)
