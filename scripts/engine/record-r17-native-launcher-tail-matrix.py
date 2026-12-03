"""Audit all9 native timing cells; never promote incomplete dimensions."""
import argparse
import collections
import hashlib
import json
import math
from pathlib import Path
import tempfile
from r17_control_tail_audit import reconcile_events

ROOT=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser();parser.add_argument('matrix');args=parser.parse_args()
def read(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256((ROOT/p).read_bytes()).hexdigest()
def ref(p):return dict(path=str((ROOT/p).resolve()),sha256=sha(p))
def digest(s):return hashlib.sha256(s.encode('utf8')).hexdigest() if s is not None else None
def verify_bindings(r):
    for p,h in {**r.get('hashes',{}),**r.get('artifactHashes',{})}.items():assert sha(p)==h,p
matrix=read(args.matrix);assert matrix['identity']=='r17-native-launcher-tail-matrix/1' and matrix['status']=='COLLECTED'
assert matrix['changedInputs']==[] and 'active' not in matrix;verify_bindings(matrix)
profile_path='docs/testing/R17-NATIVE-LAUNCHER-TAIL-v1.json';profile=read(profile_path)
assert sha(profile['baselineActor']['path'])==profile['baselineActor']['sha256'],'Original baseline actor changed'
expected=[dict(repetition=r,preset=p,mode=m) for r in [1,2,3] for p in ['2d','3d','mixed'] for m in ['native-launcher-bundled']]
assert matrix['schedule']==expected and len(matrix['cells'])==9
fixture=read(profile['fixture']);rows=[];checks=[];reference=None;artifacts=[]
parent=ROOT/'artifacts/engine-functional/r17-native-launcher-tail-record';parent.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='record-',dir=parent))
for index,(cell,identity) in enumerate(zip(matrix['cells'],expected)):
    assert {k:cell[k] for k in identity}==identity and not cell['watchdogExpired']
    receipt=cell['receipt'];assert sha(receipt['path'])==receipt['sha256'];gate=read(receipt['path']);verify_bindings(gate)
    assert len(gate['cases'])==3 and all(c['status']=='PASS' for c in gate['cases'][:2])
    assert gate['skips']==gate['changedInputs']==[]
    assert [c['id'] for c in gate['cases']]==[cell['mode']+'-'+cell['preset']+'-complete-phases-and-restoration','fixed-coverage-and-policy','per-class-original-p95-target']
    raw_path=next(p for p in gate['artifactHashes'] if p.endswith('samples.json'));raw=read(raw_path);folder=(ROOT/raw_path).parent
    pre=read(folder/'preactor.json');verify_bindings(pre)
    assert (pre['mode'],pre['selectedPreset'],pre['repetition'])==(cell['mode'],cell['preset'],cell['repetition'])
    assert pre['actorStarted'] is False
    prepared_path=next(p for p in gate['hashes'] if p.endswith('prepared.json') and 'r17-native-launcher-tail' in p)
    prepared=read(prepared_path);verify_bindings(prepared)
    assert prepared['identity']==profile['identity'] and prepared['status']=='PREPARED_NOT_MEASURED'
    assert pre['runtimeVersions']==prepared['runtimeVersions'] and pre['runtimeVersions']['electron']
    launch_path=folder/(cell['preset']+'-wire.jsonl-launch.json');launch=read(launch_path)
    assert str(launch_path) in gate['artifactHashes']
    app=Path(prepared['applicationRoot'])
    assert Path(launch['command'])==app/'bin/aigame-mcp.exe'
    assert launch['args']==['--project','.'] and Path(launch['cwd'])==folder/cell['preset']/'mcp'
    assert type(launch['launcherPid']) is int and launch['launcherPid']>0
    assert launch['env']['AIGAME_STUDIO_NODE_RUNTIME']==prepared['runtimeExecutable']
    assert Path(launch['env']['AIGAME_STUDIO_ENGINE_MCP_SERVER'])==app/'dist/electron/engine-mcp/server.js'
    for key,name in [('KERNEL_CLI','kernelctl'),('GAME_RUNTIME','ai-game-player'),('WORLD_RUNTIME','game-runtime')]:
        assert Path(launch['env']['AIGAME_STUDIO_'+key])==app/'bin'/(name+'.exe')
    player=read(prepared['currentPlayerBuild'])
    assert sha(app/'bin/ai-game-player.exe')==player['executableSha256']
    current=pre['reference'];assert current==read(folder/'reference-after.json')
    if reference is None:reference=current
    else:assert current==reference,'Reference hardware changed between fixed cells'
    samples=raw['samples'];assert all(s['status']=='PASS' for s in samples)
    seed=next(s for s in fixture['presets'] if s['preset']==cell['preset'])
    state=dict(seed['sourceHashes']);applied=[];queries=0
    lines=(folder/(cell['preset']+'-wire.jsonl')).read_text(encoding='utf8').splitlines()
    event_audit=reconcile_events(samples,[json.loads(line) for line in lines],cell['preset'],cell['repetition'])
    requests=[s for s in samples if s['kind']=='request'];assert len(lines)==len(requests)
    for line,s in zip(lines,requests):
        reply=json.loads(line);assert not reply.get('error') and not reply['result'].get('isError')
        assert len((line+'\n').encode('utf8'))==s['bytes']
        assert math.isclose(s['ms'],s['end']-s['start'],abs_tol=1e-7)
        v=reply['result']['structuredContent']
        if s['name']=='project.read_file':
            assert v['path']=='scenes/main.game.json' and digest(v['source'])==v['hash']==state[v['path']];queries+=1
        elif s['name']=='change.read':
            # This fixed neutral JSON profile stays inline; if future data pages,
            # require a new auditor that verifies reconstruction, never skip it.
            assert v.get('version')!='changeset-review/2','Unexpected page profile requires complete reconstruction audit'
            for f in v['files']:
                for side in ['before','after']:assert digest(f[side+'Text'])==f[side+'Hash']
        elif s['name']=='change.apply':
            assert v['status']=='applied'
            for f in v['files']:
                assert state.get(f['path'])==f['beforeHash']
                if f['afterHash'] is None:state.pop(f['path'],None)
                else:state[f['path']]=f['afterHash']
            applied.append(v)
    assert queries==109 and len(applied)==216 and state==seed['sourceHashes']
    for root in [folder/cell['preset']/'mcp',folder/cell['preset']/'human']:
        actual={p.relative_to(root).as_posix():sha(p) for p in root.rglob('*') if p.is_file() and '.aigame' not in p.relative_to(root).parts}
        assert actual==seed['sourceHashes'],'Final actual source differs from initial bytes'
    audit=folder/cell['preset']/'mcp/.aigame/audit.jsonl';events=[json.loads(line) for line in audit.read_text(encoding='utf8').splitlines()]
    for p in applied:
        found=[e for e in events if e.get('action')=='changeset.apply' and e.get('changeId')==p['id']]
        assert len(found)==1
        e=found[0];assert e['status']=='ok' and e['proposalHash']==p['proposalHash'] and e['approvalHash']==p['approval']['contentHash']
        assert e['approvalAuthority']['kind']=='codex' and e['approvalAuthority']['proposalHash']==p['proposalHash']
    copy=out/f'cell-{index+1:02d}-audit.jsonl';copy.write_bytes(audit.read_bytes());artifacts.append(ref(copy))
    per_cell=[]
    for kind in profile['classes']:
        for phase,n in [('warm',8),('measured',100)]:
            chosen=[s for s in samples if s['kind']==kind and s['phase']==phase];assert len(chosen)==n
            if kind!='restore':
                assert [s['ordinal'] for s in chosen]==list(range(1,n+1))
                mix=collections.Counter(s['slot'] for s in chosen)
                assert mix==({i:1 for i in range(1,9)} if phase=='warm' else {i:13 if i<=4 else 12 for i in range(1,9)})
            values=sorted(s['ms'] for s in chosen)
            g=next(g for g in raw['groups'] if g['kind']==kind and g['phase']==phase)
            assert (g['n'],g['p50'],g['p95'],g['max'],g['exceedanceCount'])==(n,values[math.ceil(n*.5)-1],values[math.ceil(n*.95)-1],values[-1],sum(v>1000 for v in values))
            row=dict(**identity,phase=phase,kind=kind,n=n,p50Ms=g['p50'],p95Ms=g['p95'],maxMs=g['max'],exceedanceCount=g['exceedanceCount'],targetMs=1000,
                     status='WITHIN_TARGET' if g['p95']<=1000 else 'EXCEEDS_TARGET');rows.append(row)
            if phase=='measured':per_cell.append(row)
    target_ok=all(r['status']=='WITHIN_TARGET' for r in per_cell)
    assert gate['cases'][2]['status']==('PASS' if target_ok else 'FAIL')
    assert gate['status']==('PASS' if target_ok else 'FAIL') and cell['exitCode']==(0 if target_ok else 1)
    assert len(raw['journeys'])==14 and [j['operations'] for j in raw['journeys']]==[8]*13+[4]
    checks.append(dict(**identity,functional='PASS',wireQueries=109,approvedApplications=216,completeSourceRestoration=True,eventAudit=event_audit,measuredClasses=5,timingTargets='PASS' if target_ok else 'FAIL',receipt=receipt))
measured=[r for r in rows if r['phase']=='measured'];assert len(measured)==45
record=dict(identity='r17-native-launcher-tail-record/1',status='NATIVE_LAUNCHER_TAIL_MATRIX_RECONCILED_FULL_QUALIFICATION_INCOMPLETE',profile=ref(profile_path),policy=ref(profile['policy']),matrix=ref(args.matrix),recorder=ref(Path(__file__)),eventAuditor=ref('scripts/engine/r17_control_tail_audit.py'),reference=reference,
            cells=checks,groups=rows,functional=dict(status='PASS_SCOPED',measuredForwardOperations=900,warmForwardOperations=72,approvedApplicationsIncludingInverse=1944),
            timing=dict(status='ALL_SCOPED_TARGETS_WITHIN_BUDGET' if all(r['status']=='WITHIN_TARGET' for r in measured) else 'SCOPED_TARGET_FAILURES',groups=45,samplesPerGroup=100,independentRuns=3,targetMs=1000,confidenceClaim=False),
            auditCopies=artifacts,missingDimensions=profile['missingDimensions'],
            entryScope=dict(measured='Private app root uses production engineMcpLaunch, actual Rust launcher and Electron runtime. Current compiled Release Player and unchanged ordinary MCP/compute bundle are hash-bound.',
                            unmeasured='Installation/distribution, complete descendant lifetime and other listed qualification dimensions remain unmeasured.',
                            evidence=[ref('scripts/engine/r17-launcher-envelope-client.mjs'),ref('studio/electron/engine-mcp-launch.ts'),ref('studio/electron/main.ts')]),
            formalProgress=dict(accepted=33,total=48),formalAdmission=False,qualification='INCOMPLETE',
            next='Preserve every timing exceedance and prior regression failure. Address failed measured groups if present; complete internal phase partition, observer equivalence, memory retention and remaining human/build/replay profiles before full R17 qualification.')
target=out/'record.json';target.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';before=status_path.read_bytes();(out/'status-before.json').write_bytes(before)
status=json.loads(before);status['currentNativeLauncherTailMatrix']=ref(target);status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(target),timing=record['timing']['status'],cells=9,formalProgress='33/48')))
