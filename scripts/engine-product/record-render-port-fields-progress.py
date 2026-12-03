"""Retain the rejected ordinary-path experiment and prove baseline restoration."""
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
sha=lambda p:digest(key(p));hashes={};archives={}
def include(p):hashes[str(p)]=sha(p)
for name in ['render-port-fields-frozen-cp2i6u9v','render-port-fields-v1-mjrpz5pr','render-port-fields-epoch-3blp4ik1','render-port-fields-final-fq9efndl']:
    manifest=root/f'artifacts/engine-product/N08/{name}/result.json'
    for r in read(manifest)['sources']:
        assert sha(r['snapshot'])==r['sha256'];archives[(key(r['source']),r['sha256'])]=r['snapshot'];include(r['snapshot'])
    include(manifest)
source=root/'scripts/engine-product/inspect-render-publication-fields.mjs';archive=root/'artifacts/engine-product/N08/inspect-render-publication-fields-first.mjs'
archives[(key(source),sha(archive))]=archive;include(archive)
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
    for p,h in mapping.items():
        if pathlib.Path(p).exists() and sha(p)==h:include(p)
        else:
            archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
previous='artifacts/engine-product/N08/binding-admission-progress-ebmutx53/result.json';bind(read(previous)['hashes']);include(previous)
gates=[]
for phase,task,run,status,cases in [
    ('N08','render-publication-fields-before','run-bCuvPp','FAIL',1),('N08','render-publication-fields-before','run-OwSoI3','PASS',1),
    ('N08','render-port-fields','run-B6yyxO','PASS',4),('N08','render-port-fields','run-921Xyc','PASS',4),('N08','render-port-fields','run-cEB1zS','PASS',5),
    ('N08','render-port-field-refresh','run-PRsZPc','FAIL',2),('N08','render-port-field-refresh','run-7cFkIO','PASS',2),('N08','render-port-field-refresh','run-u4rOeG','PASS',2),
    ('R18','controller-port-layout','run-emFE8n','PASS',5),
    ('R16','runtime-port-electron','run-gfVyIV','PASS',2),('R16','runtime-port-electron','run-fzglCh','PASS',2),
    ('N08','input-composed-marker','run-Ct2gyA','FAIL',1),('N08','input-composed-marker','run-jCEbEf','FAIL',1),
    ('N08','input-composed-marker','run-hIrVde','FAIL',1),('N08','input-composed-marker','run-nVzzrq','FAIL',1),
]:
    path=root/f'artifacts/engine-functional/{phase}/{task}/{run}/result.json';g=read(path)
    assert g['status']==status and len(g['cases'])==cases and all(c['status']==status for c in g['cases'])
    assert g['skips']==g['changedInputs']==[] and len(g['failures'])==(cases if status=='FAIL' else 0)
    bind(g['hashes']);bind(g.get('artifactHashes',{}));include(path);gates.append(dict(path=str(path),status=status,cases=g['cases']))
    if task=='runtime-port-electron':
        raw=read(g['cases'][1]['details']['receipt']);assert len(raw['cases'])==15 and len(raw['bounds'])==3
        assert all(c['status']=='PASS' for c in raw['cases']+raw['bounds']) and not raw['owner']['active']
windows=[]
for folder in ['input-composed-marker-prepared-mmeF7l/capture-LBv5ik','input-composed-marker-prepared-mmeF7l/capture-6Tqgcp','input-composed-marker-prepared-Eme2ZK/capture-IEbfWg','input-composed-marker-prepared-Eme2ZK/capture-YtDoBO']:
    path=root/'artifacts/engine-product/N08'/folder;raw=read(path/'result.json');analysis=read(path/'cold-worker-analysis.json')
    assert raw['status']=='FAIL' and raw['inputs']==[] and raw['cleanupExit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    assert len(analysis['negativeControls'])==5;bind(analysis['hashes']);include(path/'cold-worker-analysis.json')
    selected=[r for r in analysis['pairs'] if 121<=r['tick']<=130]
    windows.append(dict(raw=str(path/'result.json'),overload=raw['failedRuntime']['hostScheduleOverload'],pairs=len(analysis['pairs']),dynamicMedian={k:statistics.median(r[k] for r in selected) for k in ['requestMs','projectionMs','poseCompletionMs','mainReplyMs','publishMs','permitMs']} if selected else None))
for log in ['render-port-fields-bounds','render-port-fields-bounds-final']:
    raw=read(root/f'artifacts/engine-product/N08/{log}.log');path=pathlib.Path(raw['out'])/'result.json';r=read(path)
    assert r['status']=='PASS' and len(r['cases'])==9 and all(c['status']=='PASS' for c in r['cases']);bind(r['hashes']);include(path)
for p in (root/'artifacts/engine-product/N08').glob('render-port-fields-*.log'):
    if p.name!='render-port-fields-record.log':include(p)
for name in ['types','types-final','types-keys','restored-types','lint','lint-final','lint-keys','check-lint']:
    assert not (root/f'artifacts/engine-product/N08/render-port-fields-{name}.log').read_text(encoding='utf8').strip()
frozen=read('artifacts/engine-product/N08/render-port-fields-frozen-cp2i6u9v/result.json')
for r in frozen['sources']:assert sha(r['source'])==r['sha256'];include(r['source'])
assert not (root/'studio/electron/runtime-render-port-fields.ts').exists()
prototype=root/'scripts/engine-product/render-port-fields-prototype.ts';include(prototype)
for name in ['inspect-render-publication-fields.mjs','check-render-port-fields.mjs','check-render-port-field-refresh.mjs']:include(root/'scripts/engine-product'/name)
include(root/'docs/development/contracts/N08-RENDER-PORT-FIELDS.json');include(__file__)
record=dict(identity='n08-render-port-fields-progress/1',status='REJECTED_AFTER_ORDINARY_MEASUREMENT_PRODUCTION_BASELINE_RESTORED',qualification='NOT_RUN',previous=previous,gates=gates,windows=windows,
    prototype=str(prototype),restored=frozen['sources'],
    findings='Actual150Tick scene inspection found repeated immutable fields:29dynamic non-controller patches total4369847JSONbytes versus1789891in the existing Worker field representation. Implemented it on the ordinary private port, preserved full admission and bounded ownership, discovered/fixed ignored duplicate-refresh and stale-delta cache failures with exact existing assertions. Complete451published states over450Ticks remained equal through a real Node MessageChannel; real Electron15lifecycle and3native-bound assertions passed. Nevertheless ordinary end-to-end qualification failed for all four captures. Last prototype Tick133 overload100.323956ms; dynamic publish median3.5194ms andpermit22.60365ms. Prior source-bound baseline window measured publish2.3512ms andpermit20.8628ms over the same121..130Tick slice. Sequential noisy windows do not establish precise causal regression, but no end-to-end benefit justified the new default-path computation. Restored both production integration files exactly and moved the unshipped prototype to diagnostic scripts.',
    failures=['First diagnostic used a nonexistent session.identity getter; archived source and run-bCuvPp failure; revision now comes from the actual committed controller observation.',
      'Epoch-free prototype failed both ignored duplicate-full-refresh and stale-delta controls; all failures retained. Monotonic epoch and original order precheck fix verified before ordinary collection.',
      'Prototype windows overloaded atTicks15,131,22,133; zero latency samples; original600warmup/120actions, workload and100ms guard unchanged. Shared key-array variant also failed ordinary qualification.'],
    next='Keep the previously verified binding-admission optimization and original production MessagePort path. Investigate the dynamic Worker projection increase (roughly1.1ms beforeTick120 to3.5-4.3ms after), native request cost and current main admission; prefer eliminating derived-state reconstruction over adding another serialization pass. Current ordinary baseline remains run-jXsWSj, not the rejected prototype builds.',
    limitations=['Prototype JSON and headless counters are not actual Electron latency or sustained60Hz/full-frame/OS-present qualification.',
      'No installation/publication or active-client replacement. Listening remains user-deferred and actual elevated heap terminal is unavailable.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('render-port-fields-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='render-port-fields-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('完成并实测主进程到Workbench字段增量原型：29个动态补丁的JSON表示4.37MB→1.79MB，450Tick/451完整发布状态经真实Node消息通道一致，真实Electron15项生命周期和3项边界检查通过。补查复现重复全量刷新和过期增量使缓存失配的两个失败，加入代次与原顺序保护后原断言通过；同形键列表共享仍未改善普通运行。四个普通窗口分别在Tick15/131/22/133过载，末次动态发布中位数3.5194ms，没有建立端到端收益，因此已按冻结源逐字节恢复生产通道，原型只留诊断脚本，全部失败与旧实现保留；不计为产品能力交付或性能资格。')
task['implementation']['remaining'][0]='继续N08-02普通入口性能整改，保留已验证的动画绑定复用和原生产MessagePort路径。新增字段增量发布原型虽缩小数据且通过功能等价/真实Electron回归，但四次普通窗口仍过载、发布成本未改善，已撤回生产集成，不得据此宣称达标。下一步优先消除Tick120后Worker派生投影重建成本（约1.1→3.5–4.3ms）及原生请求/主准入成本；当前生产基线仍是run-jXsWSj，保持600热身/120输入、60Hz/16.7ms/100ms与所有待验收边界。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
