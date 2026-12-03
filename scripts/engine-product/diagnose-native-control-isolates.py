"""One diagnostic actual-native run; never eligible for numeric acceptance."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
contract_path=ROOT/'docs/development/contracts/N08-NATIVE-CONTROL-ATTRIBUTION.json';contract=read(contract_path)
baseline=read(ROOT/contract['capture']);numeric=read(ROOT/contract['baseline'])
assert numeric['status']=='FAIL_CONTROL_NUMERIC_ENVELOPE' and numeric['cells'][0]['preset']=='2d'
assert baseline['status']=='RECORDED' and baseline['coverage']['status']=='COMPLETE_SAMPLED_WINDOW'
out=Path(tempfile.mkdtemp(prefix='native-control-attribution-',dir=ROOT/'artifacts/engine-product/N08'))
def failed(kind,value,trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL',error=''.join(traceback.format_exception(kind,value,trace)),qualification='NOT_RUN'),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook=failed
for p,h in baseline['hashes'].items():assert sha(p)==h,p
binding_path=Path(baseline['nativeControlContext']['binding']['path'])
config=read(baseline['nativeControlContext']['config']['path'])
old_collector=next(Path(p) for p in baseline['hashes'] if p.endswith('collector.py'))
old_actor=old_collector.parent/'actor.mjs'
old_client=ROOT/'scripts/engine/r17-launcher-envelope-client.mjs'
old_preload=ROOT/'scripts/engine/r17-control-memory-diagnostic-preload.mjs'
bundle=Path(config['appRoot'])/'dist/electron/engine-mcp'
# Compute-service and its workers resolve siblings from their bundled module
# locations. Preserve that layout in the diagnostic copy, not only server chunks.
source_app=Path(config['appRoot'])
assert not any(p.is_symlink() for p in source_app.rglob('*'))
copied_app=out/'app';shutil.copytree(source_app,copied_app)
copied_electron=copied_app/'dist/electron'
target=copied_electron/'engine-mcp'
assert (copied_electron/'compute-service/host.js').is_file()
layout_checker=ROOT/'scripts/engine-product/check-native-control-diagnostic-layout.mjs'
subprocess.run(['node',str(layout_checker),config['runtimeExecutable'],str(copied_app),str(out)],cwd=ROOT,check=True,creationflags=subprocess.CREATE_NO_WINDOW)
entry=target/'server.js';preload=out/'preload.mjs';controls=out/'controls';controls.mkdir()
methods=[]
def specialize(original_path,target_path,changes):
    original=original_path.read_text(encoding='utf8');source=original
    for before,after in changes:
        assert source.count(before)==1,before
        source=source.replace(before,after)
    reverse=source
    for before,after in reversed(changes):
        assert reverse.count(after)==1,after
        reverse=reverse.replace(after,before)
    assert reverse==original
    target_path.write_text(source,encoding='utf8',newline='\n')
    methods.append(dict(original=str(original_path),originalSha256=sha(original_path),generated=str(target_path),generatedSha256=sha(target_path),changes=changes))
    return source
specialize(old_preload,preload,[
    ("import { Session } from 'node:inspector';", "import { Session } from 'node:inspector';\nimport {threadId,isMainThread,workerData,resourceLimits} from 'node:worker_threads';"),
    ("resolve('studio/server/engine-mcp-server.ts')", "resolve(process.env.N08_NATIVE_PROFILE_ENTRY)"),
    ("basename(dirname(project))==='mixed'", "basename(dirname(project))==='2d' && (isMainThread || workerData==='engine-mcp-isolate/1')"),
    ("resolve('artifacts/engine-functional/r17-control-phase-baseline')", "resolve("+json.dumps((ROOT/'artifacts/engine-functional/r17-control-phase-baseline').as_posix())+")"),
    ("out=join(root,String(process.pid))", "out=join(root,process.pid+'-'+threadId)"),
    ("'docs/testing/R17-MIXED-CONTROL-MEMORY-DIAGNOSTIC-v1.json'",json.dumps(contract_path.as_posix())),
    ("sequence:rows++,kind,pid:process.pid", "sequence:rows++,kind,pid:process.pid,threadId,isMainThread,resourceLimits"),
    ("e.preset==='mixed' && e.phase==='measured' && e.direction==='restore'", "e.preset==='2d' && e.phase==='measured' && ['forward','restore'].includes(e.direction)"),
    ("{samplingInterval:limits.samplingIntervalBytes}", "{samplingInterval:limits.samplingIntervalBytes,includeObjectsCollectedByMajorGC:false,includeObjectsCollectedByMinorGC:false}"),
    ("pid:process.pid,project,entry:process.argv[1]", "pid:process.pid,threadId,isMainThread,resourceLimits,project,entry:process.argv[1]")])
prefix=('import '+json.dumps(preload.as_uri())+';\n').encode('utf8')
entry.write_bytes(prefix+(bundle/'server.js').read_bytes())
assert entry.read_bytes()[len(prefix):]==(bundle/'server.js').read_bytes()
def relative(path,base):
    value=os.path.relpath(path,base).replace('\\','/');return value if value.startswith('.') else './'+value
client=out/'client.mjs'
specialize(old_client,client,[
    ("'../../studio/electron/engine-mcp-launch.ts'",json.dumps(relative(ROOT/'studio/electron/engine-mcp-launch.ts',out))),
    ("return { ...config, cwd: root };", "return { ...config,env:{...config.env,AIGAME_STUDIO_ENGINE_MCP_SERVER:"+json.dumps(str(entry))+"}, cwd: root };")])
actor=out/'actor.mjs'
actor_source=old_actor.read_text(encoding='utf8')
client_import=next(line for line in actor_source.splitlines() if 'import { envelopeClient }' in line)
# Existing generated actor and this diagnostic output both sit exactly four
# levels beneath the repository; all other relative dependency imports stay valid.
assert len(old_actor.parent.relative_to(ROOT).parts)==len(out.relative_to(ROOT).parts)
specialize(old_actor,actor,[(client_import,"import { envelopeClient } from './client.mjs';"),
    ('app=config.appRoot;', 'app='+json.dumps(str(copied_app))+';')])
collector=out/'collector.py';inputs_path=out/'inputs.json'
specialize(old_collector,collector,[
    ('ACTOR = Path('+repr(str(old_actor))+')','ACTOR = Path('+repr(str(actor))+')'),
    ("base = ROOT / 'artifacts/engine-product/N08/native-control-memory'", "base = ROOT / 'artifacts/engine-product/N08/native-control-diagnostic-memory'"),
    ("for p,h in hashes.items():assert sha(p)==h,p", "hashes.update(read(Path("+repr(str(inputs_path))+")))\nfor p,h in hashes.items():assert sha(p)==h,p"),
    ("identity='engine-native-control-memory/1'", "identity='engine-native-control-diagnostic-memory/1',diagnostic=True")])
# Compare the actor's exact original assertion calls before starting any child.
check="import assert from 'node:assert/strict';import fs from 'node:fs';import ts from 'typescript';function calls(p){const s=ts.createSourceFile(p,fs.readFileSync(p,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),a=[];function visit(n){if(ts.isCallExpression(n)&&/^assert(?:\\.|$)/u.test(n.expression.getText(s)))a.push(n.getText(s));ts.forEachChild(n,visit)}visit(s);return a}assert.deepEqual(calls(process.argv[1]),calls(process.argv[2]));"
subprocess.run(['node','--input-type=module','-e',check,str(old_actor),str(actor)],cwd=ROOT,check=True,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
for p in [preload,entry,client,actor]:subprocess.run(['node','--check',str(p)],cwd=ROOT,check=True,capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW)
method_path=out/'method.json'
method_path.write_text(json.dumps(dict(identity=contract['identity'],methods=methods,entryPrefix=prefix.decode(),originalEntry=str(bundle/'server.js'),originalEntrySha256=sha(bundle/'server.js'),baseline=contract['baseline'],qualification='NOT_RUN'),indent=2),encoding='utf8')
files=[Path(__file__).resolve(),layout_checker,out/'layout-preflight.json',contract_path,ROOT/contract['baseline'],ROOT/contract['capture'],old_collector,old_actor,old_client,old_preload,preload,client,actor,collector,method_path,*[p for p in copied_app.rglob('*') if p.is_file()]]
hashes={str(p):sha(p) for p in files};inputs_path.write_text(json.dumps(hashes,indent=2),encoding='utf8')
if '--prepare-only' in sys.argv:
    print(json.dumps(dict(method=str(method_path),collector=str(collector),status='PREPARED_NOT_RUN',qualification='NOT_RUN')));sys.exit(0)
env={**os.environ,'AIGAME_R17_MEMORY_DIAGNOSTIC_DIR':str(controls),'N08_NATIVE_PROFILE_ENTRY':str(entry)}
run=subprocess.Popen([sys.executable,'-X','utf8',str(collector),'bundled','--receipt',str(binding_path),'--memory-v3'],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
summaries=[]
with (out/'collector-output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:
        log.write(line);log.flush();print(line,end='',flush=True)
        try:
            row=json.loads(line)
            if 'path' in row and 'coverage' in row:summaries.append(row)
        except ValueError:pass
code=run.wait();reports=[read(p) for p in controls.glob('*/result.json')]
errors=[]
if code!=0:errors.append('COLLECTOR_FAILED')
if len(summaries)!=1:errors.append('COLLECTOR_RECEIPT_MISSING')
if len(reports)!=2 or {r['isMainThread'] for r in reports}!={True,False}:errors.append('ISOLATE_COVERAGE')
for report in reports:
    if report['status']!='RECORDED_DIAGNOSTIC':errors.append('UNSEALED_ISOLATE:'+str(report['threadId']))
    boundaries={(p['label'].get('direction'),p['label'].get('boundary'),p['label'].get('block')) for p in report['profiles']}
    expected={(direction,boundary,block) for direction in ['forward','restore'] for boundary,block in [('begin',0),('end',0),('end',1),('end',2)]}
    if not expected.issubset(boundaries):errors.append('ISOLATE_BOUNDARIES:'+str(report['threadId']))
changed=[p for p,h in hashes.items() if sha(p)!=h]
if changed:errors.append('CHANGED_INPUTS')
result=dict(identity=contract['identity'],status='INCOMPLETE' if errors else 'RECORDED_DIAGNOSTIC',errors=errors,exit=code,collectors=summaries,diagnostics=reports,changedInputs=changed,hashes=hashes,qualification='NOT_RUN',formalAdmission=False,artifactHashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()})
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'),status=result['status'],errors=errors)),flush=True)
sys.exit(1 if errors else 0)
