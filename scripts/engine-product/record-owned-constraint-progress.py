"""Record actual diagnostics, ownership change and current ordinary acceptance evidence."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import re
import sys
import tempfile

root=pathlib.Path.cwd()
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p))
hashes,archived={},{}
before='artifacts/engine-product/N08/owned-constraint-before-_ukds6_k/result.json'
for row in read(before)['files']:
    assert sha(row['snapshot'])==row['sha256']
    archived[(key(row['source']),row['sha256'])]=row['snapshot']
def include(p):hashes[str(p)]=sha(p)
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,mapping))
    for p,h in mapping.items():
        target=p if sha(p)==h else archived.get((key(p),h))
        assert target and sha(target)==h,p
        include(target)
previous='artifacts/engine-product/N08/bounds-version-progress-y4w1wyia/result.json'
bind(read(previous)['hashes']);include(previous);include(before)
for p in archived.values():include(p)
diagnostics=[]
for suffix,prepared,capture,analysis_names in [
    ('N08/cold-worker-stages/run-23MXv6','srVuDV','uy1L1P',['cold-worker-analysis.json']),
    ('N08/cold-native-stages/run-EoIQjg','hQyEJQ','69xjHz',['cold-worker-analysis.json','cold-native-analysis.json']),
]:
    p=root/('artifacts/engine-functional/'+suffix+'/result.json');g=read(p)
    assert g['status']=='FAIL' and len(g['cases'])==len(g['failures'])==1 and g['cases'][0]['status']=='FAIL'
    assert g['skips']==g['changedInputs']==[]
    bind(g['hashes']);bind(g['artifactHashes']);include(p)
    folder=root/f'artifacts/engine-product/N08/studio-engine-profile-prepared-{prepared}/capture-{capture}'
    raw=read(folder/'result.json')
    assert raw['warmupRuntime']==dict(tick=31,status='paused')
    assert raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    analyses=[]
    for name in analysis_names:
        a=read(folder/name);bind(a['hashes']);include(folder/name)
        assert a['qualification']=='NOT_RUN' and len(a['pairs'])==30 and len(a['negativeControls'])==5
        analyses.append(dict(path=str(folder/name),status=a['status'],summary=a['summary'],negativeControls=a['negativeControls']))
    diagnostics.append(dict(gate=str(p),raw=str(folder/'result.json'),overload=raw['failedRuntime']['hostScheduleOverload'],analyses=analyses))
tests=[]
for name,passed,failed,required in [
    ('owned-constraint-animation-tests',63,1,[]),
    ('owned-constraint-animation-tests-final',64,0,['owned_handoff_matches_every_borrowed_pose_bit_and_preserves_node_allocations','owned_handoff_preserves_original_error_precedence_and_unrelated_entries']),
    ('owned-constraint-runtime-tests',10,0,['animation_pose_port_thirty_two_committed_actors_six_hundred_ticks_match_scalar_affine_oracle','advance_controller_matches_separate_commit_world_and_all_pose_lanes_with_retry']),
]:
    p=root/f'artifacts/engine-product/N08/{name}.log';text=p.read_text(encoding='utf8')
    cases=re.findall(r'^test (\S+) \.\.\. (\S+)$',text,re.M)
    assert len([c for c in cases if c[1]=='ok'])==passed and len([c for c in cases if c[1]=='FAILED'])==failed
    assert len(cases)==passed+failed and f'{passed} passed; {failed} failed; 0 ignored;' in text
    assert all(any(c[0].endswith(n) and c[1]=='ok' for c in cases) for n in required)
    include(p);tests.append(dict(path=str(p),passed=passed,failed=failed,ignored=0,cases=cases))
studio_path,player_path,gate_path,raw_path=[pathlib.Path(p).resolve() for p in sys.argv[1:]]
builds=[]
for p,count in [(studio_path,3),(player_path,2)]:
    r=read(p);assert r['status']=='PASS' and r['changedInputs']==[] and len(r['runs'])==count
    assert all(run['status']=='PASS' and run['exit']==0 and not run.get('error') for run in r['runs'])
    bind(r['hashes']);bind(r['binaries']);include(p)
    for run in r['runs']:assert sha(run['log'])==run['logHash'];include(run['log'])
    builds.append(dict(path=str(p),runs=r['runs'],binaries=r['binaries']))
assert len(read(studio_path)['runs'][0]['cases'])==23
assert read(player_path)['runs'][0]['coverage']==dict(passed=5,required=5,failedAndIgnoredZero=True)
gate,raw=read(gate_path),read(raw_path)
assert gate['status']==raw['status'] and gate['status'] in ['PASS','FAIL'] and len(gate['cases'])==1
assert gate['cases'][0]['status']==gate['status'] and gate['skips']==gate['changedInputs']==[]
assert len(gate['failures'])==(0 if gate['status']=='PASS' else 1)
bind(gate['hashes']);bind(gate['artifactHashes']);include(gate_path);include(raw_path)
window=dict(gate=str(gate_path),raw=str(raw_path),status=raw['status'])
if raw['status']=='PASS':
    assert raw['warmup']['tick']>=600 and raw['warmup']['drained']
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert raw['boundsWork']['versioned']>0 and raw['boundsWork']['generic']==0
    assert raw['boundsWork']['slots']==10*raw['boundsWork']['versioned']
    for name in ['early-candidate-analysis.json','controller-gpu-analysis.json']:
        a=read(raw_path.parent/name);bind(a['bindings']);include(raw_path.parent/name)
    assert a['status']=='MEASURED_NOT_QUALIFIED'
    window.update(warmup=raw['warmup'],retirement=raw['retirement'],boundsWork=raw['boundsWork'],metrics={k:v for k,v in a.items() if k not in ['bindings','pairs']})
else:
    assert raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    window.update(warmup=raw.get('warmupRuntime'),overload=raw.get('failedRuntime',{}).get('hostScheduleOverload'),error=raw.get('error'),cleanupExit=raw['cleanupExit'])
for pattern in ['cold-worker-*.log','cold-native-*.log','owned-constraint-*.log']:
    for p in (root/'artifacts/engine-product/N08').glob(pattern):include(p)
for name in ['cold-worker-tools-lint','cold-native-tools-lint']:
    assert not (root/f'artifacts/engine-product/N08/{name}.log').read_text(encoding='utf8').strip()
for name in ['COLD-WORKER-STAGES','COLD-NATIVE-STAGES','OWNED-CONSTRAINT-POSE']:include('docs/development/contracts/N08-'+name+'.json')
for name in ['cold-worker-stage-hooks','prepare-cold-worker-stages','capture-cold-worker-stages','prepare-cold-native-stages','capture-cold-native-stages']:include('scripts/engine-product/'+name+'.mjs')
for name in ['analyze-cold-worker-stages','analyze-cold-native-stages']:include('scripts/engine-product/'+name+'.py')
for name in ['prepare-cold-native-stages-first.mjs','owned-constraint-tests-first.rs']:include(root/'artifacts/engine-product/N08'/name)
include(__file__)
record=dict(identity='n08-owned-constraint-progress/1',status='VALIDATED_INTERNAL_OWNED_CONSTRAINT_HANDOFF',qualification='NOT_RUN',previous=previous,before=before,
    diagnostics=diagnostics,tests=tests,builds=builds,window=window,
    implementation='Shared constrain helper preserves original hash/skeleton validation, retarget and IK order. Public borrowed apply retains copying/isolation. Internal PoseProgram now consumes its detached pose map, removes only admitted source bones and inserts constrained bones, preserving unrelated node keys/values without another clone. No retained cache, public protocol, numerical solver or scheduler changes.',
    exactCoverage=dict(bitwiseCases=12,posesPerCase=144,poseFieldsPerCase=1440,preservedNodeKeyPointers=1536,originalErrorComparisons=7,restFallbackPreserved=True,unrelatedNaNAndSignedZeroPreserved=True),
    limitations=['Worker-only and native diagnostic windows both fail atTick31 before600warmup; original failures are retained. Native62records cover31handler/frame pairs, not the64pair cap. Thirty continuous pairs excludeTick1bootstrap.',
      'Native advance-plus-pose P50=9.0611ms, encoding0.5856ms, frame preparation0.1396ms, pipe flush0.029ms. Outside-step4.4003ms includes preflight/receipt/pose and is not isolated pose CPU. Wall timings and bounded stderr do not establish performance qualification.',
      'First new test incorrectly assumed absent sampled source bone must error; original behavior uses rest fallback. Corrected test explicitly compares both successful outputs. First63pass/1failure log and source retained; original assertions untouched.',
      'First native diagnostic adapter failed exact binding-rewrite assertion before build; fixed composition and original failure retained.',
      'Copy/ownership assertions do not prove a causal end-to-end speedup. Current ordinary window result is recorded separately; no60Hz, frame16.7ms, input100ms, memory, otherpreset/DPI/repetition orOS-present qualification.',
      'Original CommitKind Debug warning retained. Hearing remains deferred; heap sampling awaits actual elevated terminal. No installation/publication; full Rust gate not rerun for this copy-only change.'],
    next='Continue current ordinary cold overload and full-frame qualification using the actual window outcome. Native prepare and Worker projection/pose costs remain measurable targets; do not erase failed windows or reduce established budgets.',hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('owned-constraint-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='owned-constraint-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('当前普通入口Worker/原生阶段计时各保留Tick31过载：30连续Tick请求中位数10.7331ms，解析0.1302ms；原生31组处理/写帧记录中，推进含姿态9.0611ms、编码0.5856ms、序列化0.1396ms、管道写0.029ms，未把等待误归因到复制或传输。约束内部调用现消费独占姿态map，保留非骨骼键值，原校验/重定向/IK及公共借用接口隔离不变；12组144姿态逐位对照、1536节点字符串分配复用、7类原错误、缺失采样静止回退通过。动画64项、原生姿态10项（含32角色600Tick）、会话23项及Player5项通过并构建当前Release；普通新窗口结果'+window['status']+'，性能资格未更新。')
task['implementation']['remaining'][0]='独占约束姿态复用已完成，当前普通窗口'+window['status']+'，详见新证据；先按实际窗口继续冷启动欠账与完整画面性能修复。原生推进含姿态、Worker投影和姿态验证仍是实测成本；不得把原生墙钟差额全算作姿态CPU，也不得以局部复制减少替代60Hz/16.7ms/100ms资格。其他负载/DPI/三次重复、真实呈现、输入、长期内存和实际听音保持待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes),window=window['status']),ensure_ascii=True))
