"""Bind actual fence-gap attribution and an isolated transform sharing candidate."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();stat=p.stat();signature=(stat.st_size,stat.st_mtime_ns)
    if p not in cache or cache[p][0]!=signature:
        with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
        after=p.stat();assert signature==(after.st_size,after.st_mtime_ns);cache[p]=(signature,value)
    value=cache[p][1];assert expected is None or expected==value,(str(p),expected,value);hashes[str(p)]=value;return p

def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for file,h in d.get(key,{}).items():bind(file,h)
    return d

def gate(name,run,count):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';d=bound(p)
    assert d['status']=='PASS' and len(d['cases'])==count and not d['failures'] and not d['skips'] and not d['changedInputs'] and all(c['status']=='PASS' for c in d['cases'])
    return dict(path=str(p),cases=d['cases'])
receipt_path=base/'input-worker-milestones-final-verification.json';receipt=read(bind(receipt_path));prior_path=base/'input-worker-milestones-progress-v__dffix/result.json';prior=read(bind(prior_path,receipt['hashes'][str(prior_path)]))
production=prior['productionSources']
for p,h in production.items():bind(p,h)
contracts=[]
for name in ('N08-INPUT-CANDIDATE-GAP.json','N08-CURRENT-RENDER-FIELD-CENSUS.json','N08-ADJACENT-TRANSFORM-REUSE.json'):
    p=root/'docs/development/contracts'/name;c=bound(p);contracts.append(str(p))
    if 'source' in c:bind(c['source'],c['sourceSha256']);bind(c['snapshot'],c['sourceSha256'])
    for f,h in c.get('sourceHashes',{}).items():bind(f,h)
owner=gate('candidate-gap-owner-parity','run-czqOrc',2);scheduler=gate('candidate-gap-scheduler-parity','run-J1sR1y',3);observer=gate('candidate-gap-observer','run-sgeJqN',2)
f=base/'input-capture-page-prepared-kQxdJs/capture-vUXttL';g=gate('input-candidate-gap','run-I6o0GN',1);raw=bound(f/'result.json');bound(f.parent/'prepared.json');input_analysis=bound(f/'input-latency-analysis.json');pub=bound(f/'input-publication-milestones-analysis.json');gap=bound(f/'input-candidate-gap-analysis.json')
assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
assert raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
assert raw['candidateGap']['overflow']==raw['candidateGap']['invalid']==0 and raw['candidateGap']['retired']
assert len(input_analysis['negativeControls'])==5 and len(pub['controls'])==len(gap['negativeControls'])==6
assert input_analysis['budget']=='PASS' and pub['orderedSerialInputs']==120 and pub['completeCandidateCount']==625 and len(pub['open'])==1
assert gap['callbackCount']==2311 and gap['fenceCount']==626 and gap['openFences']==gap['leftCensoredFences']==0 and gap['queuedCallbacksAtEnd']==1
census=gate('current-render-field-census','run-iyj5zC',1);adjacent=gate('current-transform-sharing-census','run-tIdr3r',1)
for result in (census,adjacent):
    details=result['cases'][0]['details'];c=bound(details['path']);assert details['ticks']==624 and details['warmup']==600 and details['samples']==24 and details['actors']==32 and details['closed']
    assert all(r['changed']==124 and r['objectNodes']==620 and r['numericTupleObjects']==372 and r['uniqueNumericTupleValues']==33 for r in c['samples'])
assert all(r['adjacentEqualWorldAndTransform']==93 for r in read(adjacent['cases'][0]['details']['path'])['samples'])
trial=gate('adjacent-transform-census','run-mIxeSX',1);details=trial['cases'][0]['details'];assert details['canonicalFramesEqual']==24 and details['normalizedOnly']=='payload.controller.observation.session'
original=details['original'];candidate=details['candidate'];assert original['details']['payloadHashes']==candidate['details']['payloadHashes']
for arm in (original,candidate):
    child=bound(arm['gate']);assert child['status']=='PASS' and len(child['cases'])==1 and not child['failures'] and not child['skips'];c=bound(arm['details']['path']);assert c['closed']
    expected=620 if arm is original else 155;assert all(r['objectNodes']==expected for r in c['samples'])
candidate_source=bound(base/'adjacent-transform-candidate-rzjh9_rp/candidate.json');bind(candidate_source['candidate'],candidate_source['candidateSha256']);bind(candidate_source['source'],candidate_source['sourceSha256']);bind(candidate_source['snapshot'],candidate_source['sourceSha256'])
for pattern in ('*input-candidate-gap*.mjs','analyze-input-candidate-gap.py','check-current-render-field-census.mjs','check-current-transform-sharing-census.mjs','check-adjacent-transform-census.mjs'):
    for p in (root/'scripts/engine-product').glob(pattern):bind(p)
for pattern in ('input-candidate-gap-*.log','current-render-field-census-*.log','current-transform-sharing-census-*.log','adjacent-transform-census-*.log'):
    for p in base.glob(pattern):
        if p.name!='input-candidate-gap-progress-record.log':bind(p)
assert not (base/'input-candidate-gap-lint.log').read_text(encoding='utf-8-sig').strip() and not (base/'adjacent-transform-census-lint.log').read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-input-candidate-gap-progress/1',status='EXISTING_FENCE_GAP_ATTRIBUTED_SHARED_TRANSFORM_CANDIDATE_OUTPUT_VERIFIED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(prior_path),reusedHistoricalVerification=str(receipt_path),productionChanged=False,productionSources=production,contracts=contracts,checks=dict(owner=owner['path'],scheduler=scheduler['path'],observer=observer['path']),inputDiagnostic=dict(gate=g['path'],raw=str(f/'result.json'),input=input_analysis['upperBoundMs'],budget=input_analysis['budget'],gapAnalysis=str(f/'input-candidate-gap-analysis.json'),summary=gap['summary'],slowestSixMeans=gap['slowestSixMeans'],uncertainExposureMeans=gap['slowestSixUncertainExposureMeans'],reasonCounts=gap['reasonCounts'],boundary=dict(openCandidates=pub['open'],queuedCallbacks=1,openFences=0),retirement=raw['retirement']),census=dict(original=census['path'],adjacency=adjacent['path']),candidateTrial=dict(gate=trial['path'],source=candidate_source,original=original,candidate=candidate,retention='OUTPUT_AND_WORK_REDUCTION_ONLY_LOCAL_PERFORMANCE_AND_ORDINARY_TRIAL_NOT_RUN'),
    findings=[
        'Selectedcanvas-only observation attaches to originalscheduler callbacks andexistingmain-draw fence polls. NoextraGLqueries,noopportunisticpolls,no timer/RAF/publicationchanges. Original5scheduler/ownercases and2observercases pass. Instrumentation records32768boundedscalars,inactiveclockreads0,foreignownersignored.',
        '120inputdiagnosticP9598.1094msPASS100,5originalpixelcontrols/6milestone/6gapcontrols,13processretirements pass. No comparisonclaim againstprior109/117msinstrumentedruns.626fences allclosed,2311callbacks,1queuedRAF attraceend;626candidates625completed and1draw-readyboundary candidateexplicitlycensored, notcalledleak-freepercandidatebeforestop.',
        'EmptycandidategapP957.30ms:confirmedpendingP951.50ms,readinessunobservedP956.40ms,afterobservedreadyP95.10ms. IndependentP95valuesmustnotbesummed. No content/device/scope rejection observed; only128preparationallowanceexhaustions and72unchangedpicture returns. Lastpending-to-firstreadyinterval cannotbeclaimedpureGPUdriverexecution.',
        'Slowest6sameinputcohort emptygapmean6.05ms:knownpending.5833/unobserved5.4333/afterready.0333. Unobservedexposuremean selectedcallbackrunning1.2167ms/requestedtimerdelay2.3333ms/afterrequesteddeadline1.8833ms; these arenotproof fencewasreadythen orpureCPU. No newtimerpolicytrial because earlierunchangedshortening/agevariantsfailedordinaryinput.',
        'FreshactualNativeProjectSession mixed1198fixture/32actors624ticks,600warm24inspected:124changed drawables perTick,620distinct newlysupplied fieldsubtree objects,496arrays,372shortnumericarrays with33values. Zeroequal-but-newtop-levelfields; oldanimationduplicateallocationisalreadyfixed.93of124consecutivechangedworld+transform pairs exactlyequalincluding signedzero.',
        'Isolatedcandidate keeps one previousdynamicconversion insideoneprojectionupdate. Everychangedsource stillrunstheoriginalnative3dTransform validation/conversion. Onlyafterconversion all16worldlanesObject.ismayselectpreviousprivateworld+transform. Unchanged-object identitypath preserved; no crossTickcache,no persistentcapacity or publicprotocolchange.',
        'Freshoriginalandcandidate624tickruns produceexact24canonicalpayloadhashes, normalizingonlycontrollerobservation.session. Distinct transmittedfieldsubtreeobjects620to155andarrays496to124 atall24ticks,75percentreduction. This isnot75percentreductioninallproducerallocations: conversionstillallocates andvalidateseachchangedinput. No encode/clone/decode timing orordinarycandidateinputclaimyet.',
        'Candidate remainsisolatedartifactonly; productionunchanged. Localwholehandoff performance, originalinvalid/error/lifecycle checks,typesandordinary120control+2candidate/4200window stillrequiredforretention. Targeteddiagnosticlintpassed. N08A1/A2/A3remainNOT_RUN; no install/publish ornewphysicalnoflickerclaim.'
    ],next='Complete isolated adjacent-transform candidate validation: original projection invalidation/numeric/lifecycle checks and whole encode/transfer/decode cost on the actual624tick fixture, then integrate only if frozen>=10percent/noP95regression local criterion passes and ordinary120control+2candidate/4200window qualifies. Preserve original numeric conversion perchangedmatrix, exactsignedzero comparison, no crossTickcache, and no-flicker presentation. Fence readiness intervals remain censored; do not shorten timers based solely on currentgap percentages.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='input-candidate-gap-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');assert not any('input-candidate-gap-progress-' in e for e in task['evidence']);task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('现有栅栏/调度空档归因完成：不增GL查询、不改0/4ms或RAF，原5调度/所有者与2观察器用例通过；120输入P9598.1094ms，5原输入/6里程碑/6区间负控及13退出通过，非与前轮诊断的因果收益比较。626主绘制栅栏全部关闭，2311回调；末尾1排队RAF与1已就绪未完成候选明确保留边界。无活动候选P957.30ms，确认未完成1.50ms、完成时刻未观测6.40ms、确认完成后0.10ms；P95不可相加，无内容/设备/资源拒绝，未知区间不能全归GPU。当前原生624Tick/600热身/24采样普查：每Tick124变化drawable、620待传输独立子对象、372短数组仅33组数值，93相邻世界矩阵/变换完全相同；旧动画重复字段已消除。隔离相邻变换复用候选保留每变化矩阵原数值转换，仅本次更新内完整校验后精确Object.is16项复用上一私有结果。新原版/候选各624Tick的24完整payload哈希一致（只归一化会话ID），待传输子对象620→155、数组496→124，减少75%；不等于总分配或延迟下降。候选尚未入生产，完整成本/错误生命周期/普通输入/持续窗待验；诊断lint通过，防闪烁和N08验收状态保持。')
task['implementation']['remaining'][0]=record['next']+' N06听音/N08-01管理员堆采样暂缓不变。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),productionChanged=False,status=record['status'])))
