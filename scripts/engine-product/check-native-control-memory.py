"""Synthetic admission negatives and historical raw math equivalence, not a new window."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

import native_control_memory as current

ROOT=current.ROOT
out=Path(tempfile.mkdtemp(prefix='native-control-memory-check-',dir=ROOT/'artifacts/engine-product/N08'))
cases=[];hashes={}
def bind(path):
    path=Path(path);raw=path.read_bytes();hashes[str(path.resolve())]=hashlib.sha256(raw).hexdigest();return json.loads(raw)
def reject(name,fn,code):
    try:fn()
    except ValueError as error:
        assert code in str(error),(name,str(error),code)
        cases.append(dict(id=name,status='PASS',rejection=str(error)))
    else:raise AssertionError('MUTATION_ACCEPTED:'+name)
try:
    base=116444736000000000+1700000000000*10000
    root_birth,native_birth,control_birth=map(str,[base,base+10000,base+20000])
    runtime=str(ROOT/'node_modules/electron/dist/electron.exe');launcher=str(out/'app/bin/aigame-mcp.exe');project=str(out/'2d/mcp')
    config=dict(runtimeExecutable=runtime,launcher=launcher)
    event=dict(kind='mcp-spawn',pid=20,executable=launcher,args=['--project','.'],cwd=project,beforeUnixMs=1700000000001,afterUnixMs=1700000000002)
    bound=dict(identity='native-control-process-binding/1',source='BIRTH_CHECKED_NATIVE_CHILD_AND_IMAGE',syntheticSpawnEvent=False,
        launcherPid=20,launcherBirth=native_birth,controlPid=30,controlBirth=control_birth,parentPid=20,
        launcherKey=f'20:{native_birth}',controlKey=f'30:{control_birth}',image=runtime,expectedRuntime=runtime,
        projectRoot=project,preset='2d',firstObservedSlot=1)
    control=dict(pid=30,birth=control_birth,parent=20,binding=bound)
    root=dict(pid=10,birthFileTime100ns=root_birth,parent=1,name='node.exe')
    native=dict(pid=20,birthFileTime100ns=native_birth,parent=10,name='aigame-mcp.exe')
    vm=dict(pid=30,birthFileTime100ns=control_birth,parent=20,name='electron.exe')
    def sample(slot,processes):return dict(slot=slot,sample=dict(status='MEASURED',observation=dict(rootPid=10,rootBirth=root_birth,processes=copy.deepcopy(processes))))
    samples=[sample(0,[root]),sample(1,[root,native,vm]),sample(2,[root,native,vm]),sample(3,[root])]
    assert current.validate_control(control,[event],samples,config)==(dict(pid=20,birth=native_birth),'2d')
    cases.append(dict(id='synthetic-two-hop-identity-fixture',status='PASS',scope='ADMISSION_UNIT_FIXTURE_ONLY'))
    def altered_control(field,value):
        changed=copy.deepcopy(control);changed['binding'][field]=value
        current.validate_control(changed,[event],samples,config)
    reject('synthetic-spawn-not-admitted',lambda:altered_control('syntheticSpawnEvent',True),'NATIVE_CONTROL_BINDING_VERSION')
    reject('different-image',lambda:altered_control('image',str(out/'wrong/electron.exe')),'NATIVE_CONTROL_IMAGE')
    reject('different-preset',lambda:altered_control('preset','mixed'),'NATIVE_CONTROL_PRESET')
    reject('wrong-first-native-observation',lambda:altered_control('firstObservedSlot',0),'NATIVE_CONTROL_COHORT')
    reject('different-launcher-birth',lambda:altered_control('launcherBirth',str(base+90000)),'NATIVE_CONTROL_IDENTITY')
    bad=copy.deepcopy(event);bad['args']=['--project',project]
    reject('invented-absolute-project-args',lambda:current.validate_control(control,[bad],samples,config),'NATIVE_CONTROL_LAUNCH_COMMAND')
    bad=copy.deepcopy(event);bad['cwd']='.'
    reject('relative-cwd',lambda:current.validate_control(control,[bad],samples,config),'NATIVE_CONTROL_PRESET')
    bad=copy.deepcopy(samples);bad[1]['sample']['observation']['processes']=[root,vm]
    reject('missing-native-parent',lambda:current.validate_control(control,[event],bad,config),'NATIVE_CONTROL_NATIVE_PARENT_MISSING')
    bad=copy.deepcopy(samples);bad[1]['sample']['observation']['processes'][1]['parent']=99
    reject('native-parent-outside-actor',lambda:current.validate_control(control,[event],bad,config),'NATIVE_CONTROL_NATIVE_CHAIN')
    bad=copy.deepcopy(samples);extra=copy.deepcopy(vm);extra['pid']=31;bad[1]['sample']['observation']['processes'].append(extra)
    reject('ambiguous-runtime-children',lambda:current.validate_control(control,[event],bad,config),'NATIVE_CONTROL_REPLACED_OR_AMBIGUOUS')
    bad=copy.deepcopy(samples);bad[1]['sample']['observation']['processes'][2]['pid']=31
    reject('runtime-replacement',lambda:current.validate_control(control,[event],bad,config),'NATIVE_CONTROL_REPLACED_OR_AMBIGUOUS')
    bad=[sample(0,[root]),sample(1,[root,native,vm]),sample(2,[root,native]),sample(3,[root,native,vm])]
    reject('runtime-reappearance',lambda:current.validate_control(control,[event],bad,config),'NATIVE_CONTROL_COHORT')
    # Replay old direct-Node data only to compare unchanged numeric arithmetic.
    # This bypasses native admission deliberately and cannot qualify a native VM.
    old_path=ROOT/'artifacts/engine-functional/r17-control-memory/run-xn7f4_4q/result.json';old=bind(old_path)
    raw={}
    for name in ['samples.jsonl','memory-window-events.jsonl']:
        p=old_path.parent/name;data=p.read_bytes();actual=hashlib.sha256(data).hexdigest()
        assert actual==old['artifactHashes'][str(p)]
        hashes[str(p)]=actual;raw[name]=[json.loads(line) for line in data.decode('utf-8-sig').splitlines()]
    profile=next(p for p in current.policy.load_active_policy()['policy']['memoryEnvelopesMiB'] if p['scope']=='R17 control process only')
    actor_pid=raw['samples.jsonl'][0]['sample']['observation']['rootPid']
    for c in old['controls']:
        preset=Path(c['launch']['args'][-1]).parent.name
        manifest=dict(identity='r17-memory-v3-numeric-input/1',mode=old['mode'],preset=preset,control=dict(pid=c['pid'],birth=c['birth']))
        a=current.original.evaluate(manifest,raw['memory-window-events.jsonl'],raw['samples.jsonl'],profile)
        b=current.numeric(manifest,raw['memory-window-events.jsonl'],raw['samples.jsonl'],profile,dict(pid=actor_pid))
        assert a==b and a['errors']==[]
        cases.append(dict(id=preset+'-historical-direct-node-math-equality',status='PASS',newRuntimeQualification=False))
    denied=current.numeric(manifest,raw['memory-window-events.jsonl'],raw['samples.jsonl'],profile,dict(pid=actor_pid+1))
    assert denied['status']=='INCOMPLETE_EVIDENCE' and denied['errors']==['CONTROL_NOT_BOUND_NATIVE_CHILD']
    cases.append(dict(id='numeric-kernel-requires-bound-parent',status='PASS'))
    for p in [Path(__file__),Path(current.__file__),Path(current.original.__file__),current.CONTRACT]:hashes[str(p.resolve())]=hashlib.sha256(p.read_bytes()).hexdigest()
    result=dict(identity='native-control-memory-admission-check/1',status='PASS',cases=cases,failures=[],skips=[],hashes=hashes,
        scope='SYNTHETIC_ADMISSION_AND_HISTORICAL_MATH_ONLY',qualification='NOT_RUN')
except Exception:
    import traceback
    result=dict(identity='native-control-memory-admission-check/1',status='FAIL',cases=cases,failures=[traceback.format_exc()],hashes=hashes,qualification='NOT_RUN')
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'),status=result['status'],cases=len(cases),failures=result['failures'])))
raise SystemExit(0 if result['status']=='PASS' else 1)
