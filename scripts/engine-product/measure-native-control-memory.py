"""Exact phase/collector specializations for native MCP with actual Electron."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
out=Path(tempfile.mkdtemp(prefix='native-control-method-',dir=ROOT/'artifacts/engine-product/N08'))
def failed(kind,value,trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL_PREPARATION_OR_COLLECTION',error=''.join(traceback.format_exception(kind,value,trace)),sourceSha256=sha(__file__)),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook=failed
receipt=Path(sys.argv[1]).resolve();bound=read(receipt)
assert bound['status']=='PASS' and len(bound['cases'])==1 and bound['cases'][0]['status']=='PASS'
assert bound['scope']=='ORDINARY_BUNDLE_PROVENANCE_NOT_NEW_WORKLOAD_ACCEPTANCE'
for k in ['failures','skips','changedInputs']:assert bound[k]==[]
for p,h in {**bound['hashes'],**bound['artifactHashes']}.items():assert sha(p)==h,p
config_path=Path(next(p for p in bound['artifactHashes'] if p.endswith('config.json')))
config=read(config_path);assert config['identity']=='engine-native-control-candidate/1'
admission_path=Path(sys.argv[2]).resolve();admission=read(admission_path)
assert admission['status']=='PASS' and len(admission['cases'])==17 and all(c['status']=='PASS' for c in admission['cases'])
assert admission['failures']==[] and admission['skips']==[]
assert admission['scope']=='SYNTHETIC_ADMISSION_AND_HISTORICAL_MATH_ONLY'
for p,h in admission['hashes'].items():assert sha(p)==h,p
methods=[]
def specialize(path,target,edits):
    original=path.read_text(encoding='utf8');source=original
    for before,after in edits:
        assert source.count(before)==1,before
        source=source.replace(before,after)
    reverse=source
    for before,after in reversed(edits):
        assert reverse.count(after)==1
        reverse=reverse.replace(after,before)
    assert reverse==original
    target.write_text(source,encoding='utf8')
    methods.append(dict(original=str(path),originalSha256=sha(path),generated=str(target),generatedSha256=sha(target),edits=[dict(before=a,after=b) for a,b in edits]))
    return source
actor_path=ROOT/'scripts/engine/measure-r17-control-phases-v2.mjs';actor=out/'actor.mjs'
text=actor_path.read_text(encoding='utf8');edits=[]
for match in re.finditer(r"from (['\"])(\.[^'\"]+)\1",text):
    old=match.group(0);target=(actor_path.parent/match.group(2)).resolve()
    if target.name=='r17-envelope-mcp-client.mjs':target=ROOT/'scripts/engine/r17-launcher-envelope-client.mjs'
    relative=os.path.relpath(target,actor.parent).replace('\\','/')
    if not relative.startswith('.'):relative='./'+relative
    edits.append((old,'from '+json.dumps(relative)))
edits += [
    ("host={entry:join(app,'dist/electron/engine-mcp/server.js'),env:{AIGAME_STUDIO_ROOT:app},kernelCliPath:join(app,'target/debug/kernelctl.exe'),worldRuntimePath:join(app,'target/debug/game-runtime.exe'),playerExecutable:join(app,'target/debug/ai-game-player.exe')};",
     "host={applicationRoot:app,runtimeExecutable:config.runtimeExecutable,env:{AIGAME_STUDIO_ROOT:app},kernelCliPath:join(app,'bin/kernelctl.exe'),worldRuntimePath:join(app,'bin/game-runtime.exe'),playerExecutable:join(app,'bin/ai-game-player.exe')};"),
    ("let label={preset:seed.preset,phase:'cold',slot:0},request=0;", "artifacts.push(transcript+'-launch.json');\n let label={preset:seed.preset,phase:'cold',slot:0},request=0;")]
specialize(actor_path,actor,edits)
wrapper_path=ROOT/'scripts/engine/r17-control-memory-actor.mjs';wrapper=out/'wrapper.mjs'
specialize(wrapper_path,wrapper,[
    ("import childProcess from 'node:child_process';","import childProcess from 'node:child_process';\nimport {resolve} from 'node:path';"),
    ("args:args[1],beforeUnixMs", "args:args[1],cwd:resolve(args[2]?.cwd??process.cwd()),beforeUnixMs")])
collector_path=ROOT/'scripts/engine/measure-r17-control-memory.py';collector=out/'collector.py'
identity_path=ROOT/'scripts/engine-product/native-control-identity.py'
injection="""
sys.path.insert(0,str(ROOT/'scripts/engine'))
from memory_acceptance_policy import reference
identity_spec=importlib.util.spec_from_file_location('native_control_identity',ROOT/'scripts/engine-product/native-control-identity.py')
identity_module=importlib.util.module_from_spec(identity_spec);identity_spec.loader.exec_module(identity_module)
binding_report=read(Path(args.receipt));binding_config_path=Path(next(p for p in binding_report['artifactHashes'] if p.endswith('config.json')))
binding_config=read(binding_config_path)
assert binding_config['identity']=='engine-native-control-candidate/1'
identity=identity_module.NativeControlIdentity(binding_config['runtimeExecutable'])
native_context=dict(config=reference(binding_config_path),binding=reference(Path(args.receipt)),identityModule=reference(Path(identity_module.__file__)))
hashes.update(binding_report['hashes']);hashes.update(binding_report['artifactHashes'])
admission_path=Path(ADMISSION);admission=read(admission_path)
hashes[str(admission_path)]=sha(admission_path);hashes.update(admission['hashes'])
for path in [Path(args.receipt),Path(METHOD),ROOT/'scripts/engine-product/measure-native-control-memory.py',ROOT/'scripts/engine-product/native_control_memory.py',Path(identity_module.__file__),ROOT/'docs/development/contracts/N08-NATIVE-CONTROL-ENTRY-ADAPTER.md']:
    hashes[str(path)]=sha(path)
for p,h in hashes.items():assert sha(p)==h,p
""".replace('METHOD',repr(str(out/'method.json'))).replace('ADMISSION',repr(str(admission_path)))
specialize(collector_path,collector,[
    ('ROOT = Path(__file__).resolve().parents[2]', 'ROOT = Path('+repr(str(ROOT))+')'),
    ("ACTOR = ROOT / 'scripts/engine/measure-r17-control-phases-v2.mjs'", 'ACTOR = Path('+repr(str(actor))+')'),
    ("WRAPPER = ROOT / 'scripts/engine/r17-control-memory-actor.mjs'", 'WRAPPER = Path('+repr(str(wrapper))+')'),
    ("base = ROOT / 'artifacts/engine-functional/r17-control-memory'", "base = ROOT / 'artifacts/engine-product/N08/native-control-memory'"),
    ("put('preactor.json', dict(identity=profile['identity'], mode=args.mode, actorStarted=False, hashes=hashes))", injection+"\nput('preactor.json', dict(identity=profile['identity'], mode=args.mode, actorStarted=False, hashes=hashes))"),
    ("result=dict(identity=profile['identity'],mode=args.mode,status='FAIL'", "result=dict(identity='engine-native-control-memory/1',nativeControlContext=native_context,mode=args.mode,status='FAIL'"),
    ('                # Birth-validated native ancestry', '                identity.observe(roots,live,slot)\n                # Birth-validated native ancestry'),
    ("controls=[dict(**owners[key],launch=roots[key]) for key in roots]", "launchers=[dict(**owners[key],launch=roots[key]) for key in roots]\n    controls=identity.complete(roots,owners)"),
    ('                  controls=controls,owners=', '                  launchers=launchers,controls=controls,owners='),
    ('else: child.terminate();child.wait(timeout=15)', "else: subprocess.run(['taskkill.exe','/PID',str(child.pid),'/T','/F'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW);child.wait(timeout=15)"),
    ('except Exception: child.kill();child.wait(timeout=15)', "except Exception: subprocess.run(['taskkill.exe','/PID',str(child.pid),'/T','/F'],capture_output=True,creationflags=subprocess.CREATE_NO_WINDOW);child.wait(timeout=15)")])
# AST assertions are compared before any workload process starts. Relative-import
# edits keep both Node and the original esbuild dependency scan on real files.
assertion_check="""import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import ts from'typescript';
function calls(p){const s=ts.createSourceFile(p,readFileSync(p,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),a=[];function visit(n){if(ts.isCallExpression(n)&&/^assert(?:\\.|$)/u.test(n.expression.getText(s)))a.push(n.getText(s));ts.forEachChild(n,visit)}visit(s);return a}
const a=calls(process.argv[1]),b=calls(process.argv[2]);assert(a.length>20);assert.deepEqual(b,a);console.log(JSON.stringify({originalAssertions:a.length,preserved:true}));"""
checked=subprocess.run(['node','--input-type=module','-e',assertion_check,str(actor_path),str(actor)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',check=True,creationflags=subprocess.CREATE_NO_WINDOW)
assertion_result=json.loads(checked.stdout)
(out/'method.json').write_text(json.dumps(dict(identity='native-control-memory-specialization/1',methods=methods,assertions=assertion_result,workloadChanged=False,qualification='NOT_RUN'),indent=2),encoding='utf8')
if '--prepare-only' in sys.argv:
    print(json.dumps(dict(method=str(out/'method.json'),collector=str(collector),status='PREPARED_NOT_RUN')))
else:
    run=subprocess.run([sys.executable,'-X','utf8',str(collector),'bundled','--receipt',str(receipt),'--memory-v3'],cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW)
    print(json.dumps(dict(method=str(out/'method.json'),exit=run.returncode)))
    sys.exit(run.returncode)
