"""Bind the implementation, unchanged assertions and every actual window failure."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import re
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={}
def include(p):hashes[str(p)]=sha(p)
for path in ['binding-admission-before-4x9zlmlw','binding-admission-v1-yepfu44j']:
    manifest=root/'artifacts/engine-product/N08'/path/'result.json'
    for r in read(manifest)['sources']:
        assert sha(r['snapshot'])==r['sha256'];archives[(key(r['source']),r['sha256'])]=r['snapshot'];include(r['snapshot'])
    include(manifest)
archive=root/'artifacts/engine-product/N08/animation-transition-inspect-first.mjs'
archives[(key(root/'scripts/engine-product/inspect-animation-transition.mjs'),sha(archive))]=archive
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,mapping))
    for p,h in mapping.items():
        if sha(p)!=h:
            archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
        else:include(p)
previous='artifacts/engine-product/N08/input-composed-progress-5sr1mwq5/result.json'
bind(read(previous)['hashes']);include(previous)
gates=[]
def gate(path,status,cases):
    g=read(path);assert g['status']==status and len(g['cases'])==cases and g['skips']==g['changedInputs']==[]
    assert sum(c['status']=='FAIL' for c in g['cases'])==len(g['failures'])
    assert all(c['status']==status for c in g['cases'])
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path)
    gates.append(dict(path=str(path),status=status,cases=g['cases']));return g
for task,run,status,cases in [
    ('animation-transition','run-pKBX2I','PASS',1),
    ('input-transition-profile','run-XzG6U3','FAIL',1),
    ('binding-admission-sharing','run-sPP1zW','PASS',5),
    ('binding-admission-paired','run-QSCFXM','FAIL',1),
    ('binding-admission-sharing','run-kjsY3c','PASS',5),
    ('binding-admission-paired','run-Byfrbf','PASS',1),
]:gate(root/f'artifacts/engine-functional/N08/{task}/{run}/result.json',status,cases)
paired=gates[-1]['cases'][0]['details'];assert paired['admissions']==dict(before=57600,current=768,saved=56832)
windows=[]
for name in ['binding-admission-continuous','binding-admission-continuous-repeat']:
    log=root/f'artifacts/engine-product/N08/{name}.log';text=log.read_text(encoding='utf8')
    match=re.search(r'cases; (.+)',text);assert match;path=pathlib.Path(match[1].strip())/'result.json'
    gate(path,'FAIL',1)
    record=next(json.loads(line) for line in text.splitlines() if line.startswith('{"raw":'))
    raw_path=record['raw'];raw=read(raw_path);assert raw['status']=='FAIL' and raw['warmupRuntime']['status']=='paused'
    assert raw['inputs']==[] and raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    analysis_path=pathlib.Path(raw_path).with_name('cold-worker-analysis.json');analysis=read(analysis_path)
    assert len(analysis['negativeControls'])==5;bind(analysis['hashes']);include(analysis_path)
    windows.append(dict(raw=raw_path,overload=raw['failedRuntime']['hostScheduleOverload'],pairs=len(analysis['pairs']),summary=analysis['summary']))
prepared='artifacts/engine-product/N08/input-composed-marker-prepared-OArjdj/prepared.json';p=read(prepared)
for field in ['sourceHashes','artifactHashes','projectHashes']:bind(p[field])
include(prepared)
for name in ['binding-admission-types','binding-admission-types-v2','binding-admission-lint-final','binding-admission-lint-v2']:
    assert not (root/f'artifacts/engine-product/N08/{name}.log').read_text(encoding='utf8').strip()
for pattern in ['binding-admission-*.log','animation-transition-inspect.log','input-transition-profile.log']:
    for p in (root/'artifacts/engine-product/N08').glob(pattern):
        if p.name!='binding-admission-record.log':include(p)
for name in ['N08-BINDING-ADMISSION-SHARING.json','N08-BINDING-ADMISSION-REUSE.json']:include(root/'docs/development/contracts'/name)
for name in ['inspect-animation-transition.mjs','profile-input-transition.mjs','check-binding-admission-sharing.mjs','check-binding-admission-paired.mjs']:include(root/'scripts/engine-product'/name)
include(__file__)
record=dict(identity='n08-binding-admission-progress/2',status='IMPLEMENTED_VERIFIED_ORDINARY_OVERLOAD_RETAINED',qualification='NOT_RUN',previous=previous,
    gates=gates,windows=windows,paired=paired,
    change='NativeAnimationProjection retains at most4096 latest private admitted bindings, reads current clocks each synchronous pass and exactly compares all11 playback scalars before reuse. Distinct source/skin tuples and worlds stay separate; changed values retain complete original admission; returned records remain independent.',
    findings='Unchanged150Tick project diagnosis identified128 changing actor material world transforms afterTick120 while static drawables/cameras/lights/resources stayed stable. Ordinary CPU profile reproducedTick130 overload and identified main numeric admission/transport costs. The first scope-only reuse did not reduce current fixture admissions because its skins differ; preserved paired failure led to per-binding exact-value reuse. Immediate frozen-before/current450Tick parity reduced full parses57600→768 at six actual playback transitions without reducing clock observation or changing any game state.',
    failures=['Scope-only implementation passed original functional tests but real paired admission expectation failed128versus32; archived implementation and original assertion before superseding with exact-value reuse.',
      'Initial diagnostic lint rejected one unused destructuring name; archived original script and failure log, renamed the unused binding only.',
      'Both current ordinary continuous windows retain their measured overloads and zero input latency samples. Original600Tick warmup/120actions/100ms overload guard unchanged.'],
    next='Continue current ordinary end-to-end bottleneck correction using retained stage traces. Per-binding parse reuse is verified, but native request variability and dynamic main admission/publication remain unresolved; do not claim sustained60Hz or input/full-frame qualification.',
    limitations=['No full-frame/GPU/OS-present/DPI/preset/repetition qualification. Headless timing was collected concurrently with functional checks and is not performance evidence.',
      'N06 actual listening remains user-deferred; promised elevated terminal is not yet available. No installation/publication or active-client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('binding-admission-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='binding-admission-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('定位Tick121起128个角色材质部件世界变换变化，修复共享动画投影对未变化播放状态的重复完整解析：每轮仍读取当前时钟，按世界/时钟/源/骨骼绑定保留最近一次完整准入，精确比较全部11个播放字段，变化和异常继续原准入，返回值独立、缓存最多4096项。冻结修改前450Tick完整渲染/音频/UI/摘要对照一致，完整绑定解析57600→768，仅六次播放状态变化重验；旧功能与异常断言、类型和定向lint通过。同轮相同绑定合并的初版因四部件实际骨骼绑定不同未降低真实工作量，保留原失败后修正。两次普通连续窗口仍过载，600Tick热身与120输入延迟尚未完成，未提升资格状态。')
task['implementation']['remaining'][0]='继续N08-02真实普通入口性能整改。已实现逐绑定精确值复用并通过450Tick冻结前后完整一致性，57600次解析降到768次；当前连续窗口仍触发原100ms欠账保护，阶段轨迹保留原生请求波动与主接收/发布成本，不能把工作量下降当作60Hz或16.7ms整帧通过。保持600热身/120输入、原负载/DPI/重复与听音/管理员堆采样待验收边界。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
