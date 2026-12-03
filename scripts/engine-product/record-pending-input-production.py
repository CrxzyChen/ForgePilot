"""Retain historical source identities through archived bytes after promotion."""
from pathlib import Path
exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))
pre_path=base/'pending-input-prepromotion.json';pre=read(bind(pre_path))
before={str(Path(r['path']).resolve()).casefold():r for r in pre['before']}
historical=[]
for path,digest in pre['hashes'].items():
    row=before.get(str(Path(path).resolve()).casefold())
    if row:
        assert digest==row['sha256'];bind(row['snapshot'],digest)
        historical.append(dict(original=path,archive=row['snapshot'],sha256=digest))
    else:bind(path,digest)
promotion_path=root/'docs/development/contracts/N08-PENDING-INPUT-PRODUCTION-PROMOTION.json';promotion=bound(promotion_path)
assert promotion['prepromotionSha256']==hashes[str(pre_path)]
for row in promotion['sources']:bind(row['path'],row['sha256'])
for row in promotion['after']:bind(row['path'],row['sha256']);bind(row['candidate'],row['sha256'])
folder=base/'input-capture-page-prepared-DT3g78/capture-IfIHyw'
g=gate(root/'artifacts/engine-functional/N08/pending-input-production/run-gYWg1k/result.json')
r=bound(folder/'result.json');pixel=bound(folder/'input-latency-analysis.json');admission=bound(folder/'input-publication-gate-analysis.json')
assert r['status']=='PASS' and len(r['inputs'])==120 and r['retirement']==dict(checked=13,alive=[]) and r['exit']==dict(code=0,signal=None) and not r.get('forcedCleanup')
assert r['webglContext']['preserveDrawingBuffer'] and not r['webglContext']['desynchronized']
assert len(pixel['negativeControls'])==5 and len(admission['negativeControls'])==8 and pixel['budget']=='PASS'
control=pre['ordinary'][1]['p95Ms'];p95=r['inputSummary']['p95UpperBoundMs'];assert p95<=100 and p95<=control-5
prepared=bound(base/'studio-engine-profile-prepared-bBissD/prepared.json')
method=bound(base/'studio-engine-profile-prepared-bBissD/method.json')
assert method['fullOrdinaryBuild'] and len(method['edits'])==3 and 'productSubstitutions' not in method and 'candidateObservation' not in method
assert r['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
assert 'pendingInputCutovers' not in r
types=read(base/'pending-input-production-types.log');tr=bound(types['path']);assert tr['status']=='PASS' and not tr['diagnostics']
assert not (base/'pending-input-production-lint.log').read_text(encoding='utf-8-sig').strip()
for path in base.glob('pending-input-production-*.log'):
    if not any(part in path.name for part in ['record','sync','planning','verification']):bind(path)
for path in [base/'pending-input-prepromotion-record-checked.log',base/'pending-input-promoted.json',base/'pending-input-promotion.diff']:bind(path)
bind(__file__)
record=dict(identity='n08-pending-input-production-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='ORDINARY_INPUT_CUTOVER_ADOPTED_WITH_LIFECYCLE_FIXES',qualification='NARROW_120_SAMPLE_MIXED_DPI1_UPPER_BOUND_ONLY',productionChanged=True,
    previous=pre['previous'],prepromotion=str(pre_path),promotion=str(promotion_path),historicalSourceBindings=historical,changed=promotion['after'],
    ordinaryCandidateControlRepeat=pre['ordinary'],production=dict(raw=str(folder/'result.json'),input=r['inputSummary'],commits=r['measurement']['commits'],pixelAnalysis=str(folder/'input-latency-analysis.json'),publicationAnalysis=str(folder/'input-publication-gate-analysis.json'),p95ReductionMs=control-p95,p95ReductionPercent=(control-p95)*100/control),
    attribution='Prior same20input trace: deserialize0.9792ms,GC2.48855ms,selectedgetError4.69615ms; targetstartwait21.405ms includes oldframe11.03ms and previousmaincompletion10.375ms. Script27.04805ms includes uninstrumentednative; uncovered21.8302ms not proven idle. New production timings do not remeasure those phase means.',
    checks=dict(totalActualInputPixels=480,ownedProcessRetirements=52,ordinaryNegativeControls=52,unitCases=4,scopeCases=4,actualGpuCancellationCases=1,idleResizeDeviceCases=1,types='PASS',lint='PASS'),
    behavior=['Strict newer committed input can retire one unpublished candidate per chain, retaining whole detached snapshot, owner/scope/resources and all published-outputvalidation. Authoritative Tick/input admission unchanged.','RAF-only publication, NativeUI2, preserveDrawingBuffer true/desynchronized false, two0/4ms preparation tasks retained.','Before resource disposal unbind currentprogram so later state restoration cannot use deletedprogram; reapply OBJtargets whenprojectRoot changes evenifpaths are identical.'],
    failures=pre['failuresPreserved']+['Prepromotion recorder initially selected unrelated historical contracts byfilenameglob; failed hashcheck preserved, explicit currentcontract set used in corrected recorder.'],
    limitations=['Single-machine/mixed/DPI1 repeated ordinary improvement; upperbound includes IPC and composedPNG observation, not physicalkeyboard/scanout/photons.','No fresh human wholeStudio flicker acceptance; current anti-flicker mechanism preserved and pending-picture/GPU lifecycle assertions retained.','Final lifecycle candidate and baseline both pass session/generation and identical-content differentworkspace replacement; not migration or arbitrarychangedresource qualification.','Full16.7msframe,60minute,allhosts,multidevice remain NOT_RUN; N08-02 A1/A2/A3 not promoted.'],hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='pending-input-production-progress-',dir=base))/'result.json'
with out.open('x',encoding='utf-8') as stream:json.dump(record,stream,ensure_ascii=False,indent=2);stream.write('\n')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('基于同批输入归因采用普通生产路径的有界新输入替换：同一owner/scope/resources内严格更新Tick+sequence可取消一个未发布候选，每条帧链至多一次；完整快照、发布前验证、权威Tick和RAF-only防闪烁策略保持。候选/对照/复测120输入P95=79.2151/92.4018/81.2999ms，实际替换54/87次；无源码替换器与计数器的生产构建P95=79.1710ms，比对照低13.2308ms/14.32%，四轮480实际PNG、52进程退出和52普通负控全部通过。补验发现基线也有跨项目useProgram1282和相同路径OBJ未重载，分别通过销毁前解绑program、OBJ目标effect依赖projectRoot修复；最终候选/基线4项真实session/generation/项目切换通过、完整135PNG一致、GPU资源/信号归零，另保留4单元、真实GPU取消与空闲/缩放/device恢复证据，当前源码类型和定向lint通过。全部夹具/分析失败和中间候选保留；仅窄120样本预算通过，不升级N08全资格。')
task['implementation']['remaining'][0]='新输入有界替换及两个冷路径生命周期修复已进入普通生产源码，生产120输入P95=79.1710ms（单机mixed/DPI1、包括观察开销），并非物理键盘到光子延迟。下一步在新源码上重新测提交前约27.105ms与剩余主帧完成等待，旧同批20输入phase均值不能直接作为新版本数字；GC/反序列化非旧批主要项。保持RAF-only、preserved context和一次替换上限，先测瓶颈再优化。继续原16.7ms整帧、普通重复/全宿主/60分钟/设备资格，N08-02 A1/A2/A3仍NOT_RUN；实际整窗视觉需新用户观察，不能由1像素PNG或局部viewport检查替代。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=record['status'],p95Ms=p95,reductionPercent=record['production']['p95ReductionPercent'])))
