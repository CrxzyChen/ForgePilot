"""Actual native child identity and adversarial lifecycle admission checks."""
import copy
import json
import os
from pathlib import Path
import sys
import tempfile
import time

import studio_startup_memory as current

ROOT=current.ROOT
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
build_path=Path(sys.argv[1]).resolve();build=read(build_path)
reader=current.binding.Reader()
reader.bind(current.policy.reference(build_path))
for p,h in build['hashes'].items():reader.bind(dict(path=p,sha256=h),parse=False)
reader.bind(dict(path=build['executable'],sha256=build['binarySha256']),parse=False)
out=Path(tempfile.mkdtemp(prefix='startup-memory-check-',dir=ROOT/'artifacts/engine-product/N08'))
cases=[]
def reject(name, action, expected):
    try:action()
    except ValueError as error:
        assert expected in str(error),(name,str(error),expected)
        cases.append(dict(id=name,status='PASS',rejected=str(error)))
    else:raise AssertionError('MUTATION_ACCEPTED:'+name)
try:
    launcher=current.module('startup_check_launcher',ROOT/'scripts/engine/suspended-owned-process.py').SuspendedOwnedProcess
    runtime=ROOT/'node_modules/electron/dist/electron.exe'
    entry=out/'entry.mjs';startup=out/'startup.json';stop=out/'stop.json'
    entry.write_text("import {app} from 'electron';import{writeFileSync,existsSync}from'node:fs';\nwriteFileSync("+json.dumps(str(startup))+",JSON.stringify({pid:process.pid,parent:process.ppid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,executable:process.execPath,flags:app.commandLine.getSwitchValue('js-flags')}));\napp.whenReady().then(async()=>{const deadline=Date.now()+20000;while(!existsSync("+json.dumps(str(stop))+")){if(Date.now()>deadline)app.exit(81);await new Promise(r=>setTimeout(r,10));}app.exit(0);});",encoding='utf8')
    with launcher([build['executable'],'--development',str(runtime),str(entry)],ROOT,{**os.environ,'NODE_OPTIONS':''},out/'process.log') as child:
        launch=dict(pid=child.pid,birth=child.birth,rootImage=current.capture_root(child.pid,child.birth,build['executable']))
        before=current.native.NativeSnapshotReader(child.pid,child.birth).read()
        assert before['status']=='MEASURED' and len(before['observation']['processes'])==1
        child.resume();deadline=time.monotonic()+15
        while not startup.exists():
            assert child.poll() is None and time.monotonic()<deadline
            time.sleep(.02)
        proof=current.capture_runtime(launch,str(runtime),startup)
        root,main=current.validate_binding(launch,proof,build['executable'],str(runtime))
        stop.write_text('{}',encoding='utf8');assert child.wait(10)==0
    (out/'actual-identity.json').write_text(json.dumps(dict(launch=launch,proof=proof,suspendedSnapshot=before,exit=0),indent=2),encoding='utf8')
    cases.append(dict(id='actual-suspended-bootstrap-and-native-image-bound-runtime',status='PASS',root=root,runtime=main))
    def mutation(field,value):
        altered=copy.deepcopy(proof);altered['startup'][field]=value
        current.validate_binding(launch,altered,build['executable'],str(runtime))
    reject('actor-pid-forgery',lambda:mutation('pid',root[0]),'STARTUP_ACTOR_IDENTITY')
    reject('actor-parent-forgery',lambda:mutation('parent',root[0]+1),'STARTUP_ACTOR_IDENTITY')
    reject('missing-startup-policy',lambda:mutation('flags',''),'STARTUP_ACTOR_IDENTITY')
    reject('wrong-runtime-image',lambda:current.validate_binding(launch,proof,build['executable'],str(ROOT/'wrong.exe')),'STARTUP_CHILD_IMAGE')
    reject('wrong-root-image',lambda:current.validate_binding(launch,proof,str(ROOT/'wrong.exe'),str(runtime)),'STARTUP_ROOT_IMAGE')
    tree=copy.deepcopy(proof['snapshot'])
    childrow=next(p for p in tree['processes'] if current.key(p)==main)
    childrow['parent']=0
    reject('runtime-no-longer-immediate-child',lambda:current.validate_tree(tree,root,main,str(runtime),True),'STARTUP_CHILD_DISAPPEARED')
    reject('runtime-replacement',lambda:current.validate_tree(proof['snapshot'],root,(main[0]+1,main[1]),str(runtime),True),'STARTUP_CHILD_REPLACED')
    duplicate=copy.deepcopy(proof['snapshot']);extra=copy.deepcopy(next(p for p in duplicate['processes'] if current.key(p)==main))
    extra['pid']=max(p['pid'] for p in duplicate['processes'])+10;duplicate['processes'].append(extra)
    for metric in current.METRICS:duplicate[metric]+=extra[metric]
    reject('second-immediate-runtime',lambda:current.validate_tree(duplicate,root,main,str(runtime),True),'STARTUP_CHILD_CARDINALITY')
    predates=copy.deepcopy(proof);predates['image']['birth']=str(int(root[1])-1)
    reject('runtime-predates-bootstrap',lambda:current.validate_binding(launch,predates,build['executable'],str(runtime)),'STARTUP_CHILD_IMAGE')
    # Frozen historical captures exercise only the new helper proof algorithm;
    # no historical numeric or qualification verdict is changed.
    matrix=ROOT/'artifacts/engine-product/N08/studio-memory-matrix-uotusuf3'
    run=reader.bind(current.policy.reference(matrix/'repetition-1/numeric-run.json'))
    method=reader.bind(current.policy.reference(matrix/'method.json'))
    cycles=reader.bind(run['cycles'])
    evidence=current.lifecycle.load(run,cycles,reader,current.binding.digest(method['context']))
    evidence['runtime']=evidence['parent']
    missing={current.key(p) for c in cycles for p in c['afterCloseTree']['processes'] if current.key(p) not in evidence['owners']}
    assert len(missing)==3
    proofs=[current.retirement(evidence,owner) for owner in sorted(missing)]
    assert all(p['periodicObservations']==0 for p in proofs)
    (out/'historical-boundary-algorithm-only.json').write_text(json.dumps(dict(proofs=proofs,qualification='NOT_RUN',originalFailurePreserved=True),indent=2),encoding='utf8')
    cases.append(dict(id='three-actual-boundary-only-helper-captures',status='PASS',helpers=len(proofs),historicalQualificationChanged=False))
    owner=sorted(missing)[0]
    reject('host-role-cannot-retire',lambda:current.retirement({**evidence,'hosted':{owner[0]}},owner),'LIFECYCLE_HOST_COHORT')
    changed=copy.deepcopy(cycles)
    for c in changed:
        for name in ['beforeCloseTree','afterCloseTree']:
            for p in c[name]['processes']:
                if current.key(p)==owner:p['name']='arbitrary.exe'
    reject('arbitrary-helper-role',lambda:current.retirement({**evidence,'cycles':changed},owner),'LIFECYCLE_HELPER_ROLE')
    changed=copy.deepcopy(cycles);old_birth=str(int(evidence['parent'][1])+1)
    for c in changed:
        for name in ['beforeCloseTree','afterCloseTree']:
            for p in c[name]['processes']:
                if current.key(p)==owner:p['birthFileTime100ns']=p['snapshotBirth']=old_birth
    reject('birth-before-prior-absence',lambda:current.retirement({**evidence,'cycles':changed},(owner[0],old_birth)),'BOUNDARY_HELPER_BIRTH_BRACKET')
    changed=copy.deepcopy(cycles)
    for c in changed:
        for name in ['beforeCloseTree','afterCloseTree']:
            for p in c[name]['processes']:
                if current.key(p)==owner:p['name']='conhost.exe';p['parent']=evidence['parent'][0]
    reject('console-without-git-ancestor',lambda:current.retirement({**evidence,'cycles':changed},owner),'LIFECYCLE_HELPER_ROLE')
    present=[c for c in cycles if any(current.key(p)==owner for p in c['afterCloseTree']['processes'])][0]
    only_after=[e for e in evidence['events'] if current.unix(e['sample']['observation']['beforeUnixNs'])>current.unix(present['afterCloseTree']['afterUnixNs'])]
    reject('missing-prior-absence-bracket',lambda:current.retirement({**evidence,'events':only_after},owner),'BOUNDARY_HELPER_BRACKET_MISSING')
    # Keep a present observation but introduce an absence inside its conservative lifetime.
    changed=copy.deepcopy(cycles)
    present2=next(c for c in changed if c['cycle']==present['cycle'])
    absent=copy.deepcopy(present2['afterCloseTree'])
    absent['processes']=[p for p in absent['processes'] if current.key(p)!=owner]
    present2['beforeCloseTree']=absent
    reject('ambiguous-boundary-absence',lambda:current.retirement({**evidence,'cycles':changed},owner),'BOUNDARY_HELPER_AMBIGUOUS_ABSENCE')
    assert reader.stable()
    for p in [Path(__file__),Path(current.__file__),Path(current.image_reader.__file__),current.CONTRACT,entry,runtime]:reader.bind(current.policy.reference(p),parse=False)
    result=dict(identity='studio-startup-memory-check/1',status='PASS',cases=cases,failures=[],skips=[],hashes=reader.hashes,
        artifactHashes={str(p):current.policy.reference(p)['sha256'] for p in out.iterdir() if p.is_file()},qualification='NOT_RUN')
except Exception:
    import traceback
    result=dict(identity='studio-startup-memory-check/1',status='FAIL',cases=cases,failures=[traceback.format_exc()],hashes=reader.hashes,qualification='NOT_RUN')
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps(dict(result=str(out/'result.json'),status=result['status'],cases=len(cases),failures=result.get('failures'))))
raise SystemExit(0 if result['status']=='PASS' else 1)
