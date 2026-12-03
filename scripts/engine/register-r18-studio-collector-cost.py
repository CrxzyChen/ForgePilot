"""Register completed conditional measurements without advancing formal acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
verification=Path(sys.argv[1]).resolve();v=read(verification)
assert v['status']=='MEASURED_CONDITIONAL_COLLECTOR_COST' and v['phase']=='matrix' and v['independentParents']==18
assert v['qualification']=='NOT_RUN' and v['formalAdmission'] is False and len(v['arms'])==18 and len(v['pairs'])==9
assert len(v['corruptionControls'])==12 and all(x['status']=='REJECTED' for x in v['corruptionControls'])
bindings=dict(v['sourceHashes'])
bindings[str(verification)]=sha(verification)
preflight=Path(sys.argv[2]).resolve();pre=read(preflight)
assert pre['status']=='PASS_WIRING_ONLY' and pre['independentParents']==2 and len(pre['corruptionControls'])==12
for p,h in pre['sourceHashes'].items():
    assert p not in bindings or bindings[p]==h,p
    bindings[p]=h
bindings[str(preflight)]=sha(preflight)
probe=Path(sys.argv[3]).resolve();probe_report=read(probe)
assert probe_report['status']=='PASS' and len(probe_report['cases'])==9 and all(c['status']=='PASS' for c in probe_report['cases'])
assert not probe_report['skips'] and not probe_report['failures'] and not probe_report['changedInputs']
for p,h in {**probe_report['hashes'],**probe_report['artifactHashes']}.items():
    assert p not in bindings or bindings[p]==h,p
    bindings[p]=h
bindings[str(probe)]=sha(probe)
for path in [Path(__file__).resolve(),ROOT/'scripts/engine/reference-machine.ts']:
    bindings[str(path)]=sha(path)
for path,digest in bindings.items():assert sha(path)==digest,path
protected={
 'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
 'docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
 'docs/design/R18-COMBINED-CONTRACT-v1.json':'5cf2f0169c7d638567a7271fca6cd7370e6aaf5e31e4720a9b5516354b79238e'}
for p,h in protected.items():assert sha(ROOT/p)==h,p
base=ROOT/'artifacts/engine-functional/r18-studio-collector-cost'
out=Path(tempfile.mkdtemp(prefix='review-',dir=base))
review={'identity':'r18-studio-collector-cost-review/1','status':v['status'],
 'verification':{'path':str(verification),'sha256':sha(verification)},
 'preflight':{'path':str(preflight),'sha256':sha(preflight)},
 'probeControls':{'path':str(probe),'sha256':sha(probe),'passed':9},
 'summary':{'presets':3,'repetitions':3,'pairs':9,'independentWindows':18,'totalDraws':75600,'measuredDraws':64800,'normalExits':18,'retiredObservedOwners':sum(a['retiredObservedOwners'] for a in v['arms']),'measuredCommittedTicks':sum(a['work']['committedTicks'] for a in v['arms']),'corruptionControls':12,'skips':0},
 'scope':'Ordinary current-source private Studio main/renderer, inherited verified preload/native-session worker and pinned Release game-runtime. Other copied helper binaries retain their existing build scope; this is not a complete Release Studio admission.',
 'referenceScope':'Reference identity details come from the unchanged read-only referenceMachine helper; its HEADLESS_CPU_BASELINE label does not describe these actual Electron windows. Each arm separately records actual Electron GPU information and canvas renderer/geometry.',
 'pairs':v['pairs'],'limitations':v['limitations'],'bindings':bindings,'protected':protected,'qualification':'NOT_RUN','formalAdmission':False}
findings=[]
for preset in ('2d','3d','mixed'):
    arms=[a for a in v['arms'] if a['preset']==preset]
    assert all(list(a['advanceBatchMs'])==['1'] for a in arms)
    findings.append({'preset':preset,'scope':'Descriptive range of six separately retained arms, not pooled percentiles or a significance claim.',
      'ticksPerSecondRange':[min(a['work']['ticksPerSecond'] for a in arms),max(a['work']['ticksPerSecond'] for a in arms)],
      'singleTickHostDurationP95MsRange':[min(a['advanceBatchMs']['1']['p95'] for a in arms),max(a['advanceBatchMs']['1']['p95'] for a in arms)],
      'drawSectionP95MsRange':[min(a['drawCpuMs']['p95'] for a in arms),max(a['drawCpuMs']['p95'] for a in arms)]})
review['empiricalFindings']=findings
review_path=out/'record.json';review_path.write_text(json.dumps(review,ensure_ascii=False,indent=2),encoding='utf-8')
ref={'status':v['status'],'path':str(review_path),'sha256':sha(review_path),'summary':review['summary'],'empiricalFindings':findings,'originalCases':['P90-02-C4','P91-02-C1','P92-01-C4'],'remaining':['Actual presentation/fullframe/GPU/physical-input association and original performance qualification','Independent active-memory tolerance and bounded-memory qualification','Complete four-path strategy/source applicability and performance admission; conditional common-probe measurements are not an allowed-overhead threshold','Deferred second physical audio output/GPU administrator capture and unavailable real192DPI remain explicit'],'qualification':'NOT_RUN','formalAdmission':False}
registration=Path(tempfile.mkdtemp(prefix='registration-',dir=base));changes=[]
for name in ['R16-ACCEPTANCE-V2-STATUS.json','R18-INDEPENDENT-CONSTRUCTION-STATUS.json','ENGINE-DELIVERY-QUEUE-v1.json']:
    p=ROOT/'docs/testing'/name;before=p.read_bytes();(registration/name).write_bytes(before);d=read(p)
    assert d['qualification']=='NOT_RUN' and d['formalAdmission'] is False
    formal=d.get('formalProgress');d['currentStudioCollectorCost']=ref
    if name=='R18-INDEPENDENT-CONSTRUCTION-STATUS.json':
        case=next(c for c in d['originalCases'] if c['id']=='P92-01-C4')
        assert case['status']=='NOT_RUN';case['currentExecution']['supplementalStudioCollectorCost']=ref
    if name=='ENGINE-DELIVERY-QUEUE-v1.json':
        row=next(r for r in d['queue'] if r['id']=='studio-frame-commit-association')
        row['status']='CONTINUOUS_COLLECTION_FUNCTIONAL_PARITY_AND_CONDITIONAL_COST_MEASURED'
        row['currentConditionalCost']={k:ref[k] for k in ('path','sha256')}
        row['firstAction']='Reuse the completed Studio ledger,4200draw collection,three-preset functional parity and18-window declared-order conditional cost matrix. Do not repeat unchanged collection/parity/cost. Both collector arms in3d/mixed show about34committedTicks/s and about32ms singleTick host P95 under the common probe; investigate and fix the actual native/worker/projection/UI delivery path using existing phase attribution and narrowly targeted new evidence. These are not GPU/fullframe or native-only durations. Complete actual-presentation/fullframe/physical-input provenance under the original budgets. Independent bounded-memory method remains priority0; GPU/audio device deferrals remain unchanged.'
        d['date']='2026-10-17'
    assert d.get('formalProgress')==formal
    p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    changes.append({'path':str(p),'beforeSha256':hashlib.sha256(before).hexdigest(),'afterSha256':sha(p),'beforeSnapshot':str(registration/name)})
p=ROOT/'docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md';before=p.read_bytes();snapshot=registration/p.name;snapshot.write_bytes(before)
text=p.read_text(encoding='utf-8');parts=text.split('\n\n',2)
assert parts[0]=='# R18：整体验收、性能资格与开发规范' and parts[1].startswith('2026-10-16 当前交付收口：')
relative=review_path.relative_to(ROOT).as_posix()
latest=(
 '2026-10-17 当前交付状态：R18 已完成 15/24 个原案例的独立范围核验，正式仍为 0/6，总体 33/48。'
 '三预设各三次创作旅程，以及 Studio/Player 六个单元的 60 分钟功能时长矩阵均已完成；不再将这些事项列为待运行。'
 'Studio 提交账本、连续 4,200 次绘制采集和三预设开关功能一致性已完成。'
 '本次进一步完成三预设各三次开关对照，共 18 个真实窗口、75,600 次绘制，其中 64,800 次为固定热身后的样本；'
 f'逐重复的绘制段、间隔、运行批次开销及真实工作量见[数值测量核对](../../{relative})。'
 '本次共同探针条件下，3D/mixed 的开关两端均约 34 Tick/秒，单 Tick 宿主处理 P95 约 32ms；这条运行路径是待处理的实质性能缺口。'
 '这是共同探针条件下的采集器开销测量，不是完整帧/GPU/物理输入或内存资格通过。\n\n'
 '仍需完成：独立内存趋势校准与同修订资格；完整帧与物理输入的可信关联、原参考机数值资格及实际超预算项的产品修复；'
 '原案例证据和两端交付矩阵收口。第二物理音频输出和管理员 GPU 采集维持暂缓，真实 192 DPI 尚无覆盖。'
 'R16/R17 正式前置依赖未解除，预算和原案例身份保持。当前机器可读状态见[施工状态](../testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json)。\n\n'
 '以下保留较早施工记录；其中的“待完成”描述只代表记录当时状态，当前剩余项以上文及施工状态 JSON 为准。')
p.write_text(parts[0]+'\n\n'+latest+'\n\n'+parts[2],encoding='utf-8')
changes.append({'path':str(p),'beforeSha256':hashlib.sha256(before).hexdigest(),'afterSha256':sha(p),'beforeSnapshot':str(snapshot)})
for p,h in protected.items():assert sha(ROOT/p)==h,p
record={'identity':'r18-studio-collector-cost-registration/1','review':ref,'changes':changes,'formalProgress':'33/48; R16 3/6, R17 0/6, R18 0/6','originalCaseCountsUnchanged':{'R17':21,'R18':15},'qualification':'NOT_RUN','formalAdmission':False}
(registration/'record.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'review':str(review_path),'reviewSha256':sha(review_path),'registration':str(registration/'record.json')}))
