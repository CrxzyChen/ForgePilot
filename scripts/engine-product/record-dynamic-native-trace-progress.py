"""Retain later native diagnostics, full parity and unchanged ordinary failures."""
import collections
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import statistics
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={};superseded=[]
def include(p):hashes[str(p)]=sha(p)
for name in ['dynamic-native-trace-before-pq5xj1ui','dynamic-native-debug-before-5gufwjqz']:
    path=root/f'artifacts/engine-product/N08/{name}/result.json'
    for r in read(path)['sources']:
        assert sha(r['snapshot'])==r['sha256'];archives[(key(r['source']),r['sha256'])]=r['snapshot'];include(r['snapshot'])
    include(path)
previous='artifacts/engine-product/N08/render-projection-progress-o7xj8vcm/result.json'
previous_hashes=read(previous)['hashes']
# Recover the earlier debug executable from its already verified retained copy.
old_debug=root/'artifacts/engine-product/N08/owned-constraint-before-_ukds6_k/target/debug/game-runtime.exe'
archives[(key(root/'target/debug/game-runtime.exe'),sha(old_debug))]=str(old_debug)
unavailable=(key(root/'target/debug/ai-game-player.exe'),'1f018de18d0a48e767444870507701bd0c94a4d9a7af5774a9686c9ac2ded066')
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
    for p,h in mapping.items():
        if pathlib.Path(p).exists() and sha(p)==h:include(p)
        else:
            archived=archives.get((key(p),h))
            if archived:
                assert sha(archived)==h;include(archived)
            elif (key(p),h)==unavailable:
                if not superseded:superseded.append(dict(source=p,originalSha256=h,currentSha256=sha(p),status='HISTORICAL_BINARY_SUPERSEDED_NOT_REVERIFIED',reason='Required pre-change Rust regression rebuilt the mutable target/debug Player. No retained binary with this older hash was found; historical receipts and their original hash remain intact, but are not current evidence. New current-source full Rust/Player and composition results are bound separately.'))
            else:raise AssertionError((p,h))
bind(previous_hashes);include(previous)
rust=[]
for name in ['run-Lpx8Ny','run-0fT9vF']:
    path=root/f'artifacts/r10-architecture/rust-regression/{name}/result.json';r=read(path)
    assert r['status']=='PASS' and r['changedInputs']==[] and len(r['ignored'])==131
    assert all(x['exit']==0 and not x.get('error') for x in r['runs'])
    cases=[c for run in r['runs'] for c in run['cases']]
    assert not any(c['status']=='FAILED' for c in cases)
    bind(r['hashes']);bind(r['binaries']);include(path)
    for run in r['runs']:include(run['log'])
    rust.append(dict(path=str(path),passed=sum(c['status']=='ok' for c in cases),ignored=r['ignored'],caseCount=len(cases)))
a=read(rust[0]['path']);b=read(rust[1]['path'])
case_bag=lambda r:collections.Counter((c['target'],c['name'],c['status']) for run in r['runs'] for c in run['cases'])
assert not (case_bag(a)-case_bag(b))
added=list((case_bag(b)-case_bag(a)).elements())
assert len(added)==1 and added[0][1].endswith('compound_trace_window_arguments_are_canonical_bounded_and_opt_in') and added[0][2]=='ok'
gates=[]
for family,name,expected in [
    ('artifacts/r10-architecture/P67-03','run-TnNAho',['PASS','FAIL','FAIL','PASS']),
    ('artifacts/r10-architecture/P67-03','run-nCxUTV',['PASS']*4),
    ('artifacts/engine-functional/N08/dynamic-native-trace','run-cRHB3g',['PASS']*2),
    ('artifacts/engine-functional/N08/input-composed-marker','run-05uOdb',['FAIL']),
    ('artifacts/engine-functional/N08/input-composed-marker','run-KTh7wu',['FAIL']),
]:
    path=root/f'{family}/{name}/result.json';g=read(path)
    assert [c['status'] for c in g['cases']]==expected and g['changedInputs']==[] and g['skips']==[]
    assert len(g['failures'])==expected.count('FAIL')
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path)
    gates.append(dict(path=str(path),status=g['status'],cases=g['cases']))
builds=[]
for name in ['studio-commit-clock-build-l5QO0r','player-commit-clock-build-laDN2Y']:
    path=root/f'artifacts/engine-product/N08/{name}/result.json';r=read(path)
    assert r['status']=='PASS' and r['changedInputs']==[]
    assert all(run['status']=='PASS' and run['exit']==0 for run in r['runs'])
    bind(r['hashes']);bind(r['binaries']);include(path)
    for run in r['runs']:assert sha(run['log'])==run['logHash'];include(run['log'])
    builds.append(str(path))
windows=[]
for folder in ['capture-rm4zVx','capture-o1WIVT']:
    path=root/'artifacts/engine-product/N08/input-composed-marker-prepared-VnC4Mc'/folder
    r=read(path/'result.json');w=read(path/'cold-worker-analysis.json');n=read(path/'dynamic-native-analysis.json')
    assert r['status']=='FAIL' and r['inputs']==[] and r['cleanupExit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
    assert len(w['negativeControls'])==5
    assert n['records']==(0 if folder=='capture-rm4zVx' else 82)
    assert len(n['negativeControls'])==(0 if n['records']==0 else 5)
    bind(n['hashes']);include(path/'dynamic-native-analysis.json')
    selected=[v for v in w['pairs'] if 121<=v['tick']<=141]
    windows.append(dict(path=str(path/'result.json'),overload=r['failedRuntime']['hostScheduleOverload'],nativeRecords=n['records'],nativeSummary=n['summary'],workerDynamicMedian={k:statistics.median(v[k] for v in selected) for k in ['requestMs','projectionMs','poseCompletionMs','mainReplyMs','publishMs','permitMs']} if selected else None))
for name in ['studio-engine-profile-prepared-mGHcIi','input-composed-marker-prepared-VnC4Mc']:
    path=root/f'artifacts/engine-product/N08/{name}/prepared.json';r=read(path)
    for field in ['sourceHashes','artifactHashes','projectHashes']:bind(r[field])
    include(path)
for p in (root/'artifacts/engine-product/N08').glob('dynamic-native-trace-*.log'):include(p)
include(root/'artifacts/engine-product/N08/prepare-dynamic-native-trace-first.mjs')
assert '17 passed; 0 failed; 0 ignored;' in (root/'artifacts/engine-product/N08/dynamic-native-trace-port-tests.log').read_text(encoding='utf8')
assert not (root/'artifacts/engine-product/N08/dynamic-native-trace-lint-final.log').read_text(encoding='utf8').strip()
for name in ['check-dynamic-native-trace.mjs','prepare-dynamic-native-trace.mjs','analyze-dynamic-native-trace.py']:include(root/'scripts/engine-product'/name)
include(root/'docs/development/contracts/N08-DYNAMIC-NATIVE-TRACE.json');include(__file__)
record=dict(identity='n08-dynamic-native-trace-progress/1',status='LATER_NATIVE_ATTRIBUTION_IMPLEMENTED_ORDINARY_QUALIFICATION_FAILED',qualification='NOT_RUN',previous=previous,
    rust=rust,addedRustCases=added,gates=gates,builds=builds,windows=windows,supersededMutableArtifacts=superseded,
    findings='Added opt-in canonical bounded trace-after-Tick selection to the native process adapter, preserving default behavior and64handler/64frame cap. Three actual180Tick sessions (old plain/current plain/current traced) matched all181state/render/audio/UI snapshots; traced output exactly101..164and9invalidCLI controls passed. Current full Rust regression1066passed/131ignored; unchanged original cases plus one new argument test. Current composition4/4passed. Ordinary first window failedTick26beforetrace; second failedTick141with41paired native handler/frame records. Posttransition native handlerP50=6.2543ms,step3.006ms,advance outside step2.7719ms,encode0.4301ms,frameprepare0.1399ms,flush0.0626ms. Encoding is a small portion of the observed later handler cost; do not prioritize a new codec on this evidence.',
    failures=['Initial composition2/4failed because the regression receipt preceded the new source; retained run-TnNAho. Fresh current-source regression then same4assertions passed run-nCxUTV.',
      'First derived diagnostic builder replaced an insertion marker needed by the enclosing adapter; preserved script/log and generated derivation. Moved input binding to the enclosing adapter; final ordinary build passed.',
      'Both unchanged600warmup120input windows failed the100ms overload guard,atTick26/141;zero latency samples. First dynamic window has0records/0native-negative-controls,second82records/5controls. No invented missing tail.'],
    next='Continue N08-02 implementation using paired native/Worker evidence. Dynamic Worker projection2.4588ms,posecompletion1.7059ms,mainreply1.6567ms,publish2.504ms,permit19.3455ms; native runtime adds about1.13ms at transition, while JS projection and main publication also rise. Remove redundant derived world/type/metadata work and inspect actor/pose advance costs; preserve full numerical admission. The traced diagnostic window is not a new ordinary uninstrumented performance pass.',
    limitations=['All timings are elapsed wall time; outside-step includes preflight,pose,receipt work and is not isolated pose CPU. Native stderr can perturb scheduling. No cross-clock subtraction.',
      'N08-02acceptance remains NOT_RUN. Listening stays user-deferred; actual elevated heap terminal unavailable. No install/publication/client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('dynamic-native-trace-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='dynamic-native-trace-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('补齐动画切换后的原生采样：新增显式采样起点，保持默认行为和64组上限。旧版本/当前默认/当前采样三路180Tick完整结果一致，实际采样101–164，9项参数拒绝通过；当前Rust1066通过、131忽略，架构4/4通过。普通窗口Tick26/141过载，第二轮得到41组原生与Worker配对：切换后原生处理6.2543ms，其中模拟3.006ms、模拟外姿态及回执2.7719ms、编码0.4301ms，排除优先重写编码的依据；仍无性能资格和输入延迟样本。')
task['implementation']['remaining'][0]='继续N08-02普通入口整改：新诊断窗口run-KTh7wu在Tick141过载，41组原生配对证明切换后原生处理6.2543ms、编码仅0.4301ms；Worker投影2.4588ms、姿态完成1.7059ms、主进程准入1.6567ms、发布2.504ms，整体Tick19.3455ms。优先消除派生世界类型/元数据重复分配，并检查角色姿态及模拟成本；不降低完整准入、600热身/120输入、60Hz/16.7ms/100ms和待验收边界。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),supersededMutableArtifacts=len(superseded)),ensure_ascii=True))
