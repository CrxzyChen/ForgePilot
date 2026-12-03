"""Record cheap binding queries, the unsafe inactivity inference and rejected joint trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,h=None):
    p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p);assert h is None or actual==h,(str(p),h,actual);hashes[str(p)]=actual;return p
def bound(p):
    r=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes','candidateHashes'):
        for file,h in r.get(key,{}).items():bind(file,h)
    return r
def gate(task,run):
    p=root/'artifacts/engine-functional/N08'/task/run/'result.json';g=bound(p)
    assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    assert not g['failures'] and not g['skips'] and not g['changedInputs']
    return str(p),g['cases'][0]['details']

folder=base/'input-capture-page-prepared-m72g1w/capture-BQPydh';raw=bound(folder/'result.json');analysis=bound(folder/'flush-guard-scopes-analysis.json');bound(folder.parent/'prepared.json')
scope_gate,_=gate('flush-guard-scopes','run-7u3taJ')
assert raw['exit']==dict(code=0,signal=None) and raw['retirement']==dict(checked=13,alive=[]) and len(raw['inputs'])==120
assert analysis['calls']==5816 and analysis['roots']==727 and len(analysis['controls'])==6 and len(analysis['inputControls'])==5
rows={r['name']:r for r in analysis['rows']};assert rows['controller-gpu-candidate.ts:gl:indexed-binding']['calls']==2908
assert abs(sum(r['selfMs'] for r in rows.values())-analysis['rootMs'])<.01
assert set(analysis['notInvoked'])=={'controller-gpu-candidate.ts:gl:'+n for n in ('allocation','deletion','feedback-active','feedback-generic-buffer','state-write')}

binding_gate,binding_details=gate('foreign-feedback-bindings','run-aMPqf4');assert len(binding_details['rows'])==6
for row in binding_details['rows']:
    expected='PASS' if row['variant'].endswith('generic-only') else 'FAIL'
    assert row['outcome']['status']==expected and row['contextLost']==(expected=='FAIL')
    if row['variant'].endswith('indexed-only'):assert row['bindingState']['indexedDummy'] and not row['bindingState']['genericDummy']
    if row['variant'].endswith('generic-only'):assert row['bindingState']['genericDummy'] and not row['bindingState']['indexedDummy']
empty_gate,empty_details=gate('feedback-empty-active','run-SjSi4g');assert len(empty_details['rows'])==4 and empty_details['emptyDoesNotProveInactive'] is True
for row in empty_details['rows']:
    assert row['active'] is True and row['isPaused']==row['paused']
    assert row['empty']==(row['operation']=='delete') and row['error']==(0 if row['operation']=='delete' else 1282)

local_gate,local=gate('combined-certificate-flush','run-0IURzF');local_analysis=bound(base/'combined-certificate-flush-check-In6JLU/analysis.json')
assert local==local_analysis and local['decision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and 0<local['reduction']<.10
assert len(local['controls'])==9 and local['pairs']==31 and local['queryCounts']==dict(original=2,candidate=1)
assert local['allocated']==local['deleted']==238 and local['ownedAfterClose']==0 and local['productionChanged'] is False
local_raw=bound(base/'combined-certificate-flush-check-In6JLU/result.json');assert len(local_raw['pairs'])==31

source_receipt=root/'artifacts/engine-product/N08/gpu-sync-source-dv5pkvx1/sources.json';sources=bound(source_receipt)
assert sources['runtimeChromeVersion']=='152.0.7977.65' and sources['binaryBuildAttestation'] is False
for row in sources['rows']:bind(row['source'],row['sha256'])
webgl=pathlib.Path(next(row['source'] for row in sources['rows'] if row['path'].endswith('webgl2_rendering_context_base.cc')))
client=pathlib.Path(next(row['source'] for row in sources['rows'] if row['path'].endswith('gles2_implementation.cc')))
source_review=dict(runtimeChromeVersion=sources['runtimeChromeVersion'],binaryBuildAttestation=False,files=[str(webgl),str(client)],
    findings=['Matching-version Blink getIndexedParameter(TRANSFORM_FEEDBACK_BUFFER_BINDING) returns the WebGLTransformFeedback cached indexed buffer, not a ContextGL query; ordinary binding and generic binding getters also return cached references.',
              'GLES2 client max_transform_feedback_separate_attribs is cached capability data. TRANSFORM_FEEDBACK_ACTIVE instead routes through GetBooleanParameter; do not substitute inexpensive binding state for this semantic flag.',
              'beginTransformFeedback requires buffers and bindBufferBase/Range refuse active feedback, including paused. This alone is insufficient: actual deleteBuffer observations leave active=true with every indexed binding null.'],
    limitation='Matching reported upstream version source is supporting interpretation, not binary build attestation or cross-browser proof.')
for name in ('N08-FLUSH-GUARD-SCOPES.json','N08-FOREIGN-FEEDBACK-BINDINGS.json','N08-COMBINED-CERTIFICATE-FLUSH.json'):
    c=bound(root/'docs/development/contracts'/name)
    if 'source' in c:bind(c['source'],c['sourceSha256'])
    if 'controllerSnapshot' in c:bind(c['controllerSnapshot'],c['controllerSha256'])
for name in ('prepare-flush-guard-scopes.mjs','capture-flush-guard-scopes.mjs','analyze-flush-guard-scopes.py','check-foreign-feedback-bindings.mjs','check-feedback-empty-active.mjs','check-combined-certificate-flush.mjs'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('flush-guard-scopes-*.log','foreign-feedback-bindings-*.log','feedback-empty-active-*.log','combined-certificate-flush-*.log'):
    for p in base.glob(pattern):
        if p.name!='flush-guard-scopes-progress-record.log':bind(p)
for name in ('flush-guard-scopes-lint.log','foreign-feedback-bindings-lint.log','feedback-empty-active-lint.log','combined-certificate-flush-lint.log'):
    assert not (base/name).read_text(encoding='utf8').strip()
spec=read(root/'docs/development/contracts/N08-FLUSH-GUARD-SCOPES.json')
for file,h in spec['sourceHashes'].items():bind(file,h)
bind(__file__)
record=dict(identity='n08-flush-guard-scopes-progress/1',status='QUERY_COST_SMALL_INDEXED_HAZARD_CONFIRMED_EMPTY_ACTIVE_COUNTEREXAMPLE_COMBINED_TRIAL_REJECTED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),productionChanged=False,
    diagnostic=dict(gate=scope_gate,analysis=str(folder/'flush-guard-scopes-analysis.json'),**{k:analysis[k] for k in ('calls','roots','rootMs','rows','notInvoked','controls','inputControls','inputP95Ms','retirement')}),
    bindingDiagnostic=dict(gate=binding_gate,**binding_details),emptyActiveDiagnostic=dict(gate=empty_gate,**empty_details),sourceReview=source_review,
    combinedLocalTrial=dict(gate=local_gate,**local),productionSources=spec['sourceHashes'],
    findings=[
        'Frozen withdrawn guard observed727calls,5816nested invocations:9.8ms union,0.01348ms mean. Actual flush3.7ms; binding1.5ms/capacity0.9ms/2908indexed reads0.7ms. No active-query or allocation/deletion/state-write branch invoked. Native-expression wall includes observer overhead; the40.95ms ordinary difference cannot be labelled added query CPU cost from these data.',
        'Binding experiments prove generic-only bindings pass, indexed-only bindings fail even after generic unbinding, and unbinding generic only aroundflush fails. A generic-binding-only guard would omit the observed failure condition.',
        'Actual active and paused deleteBuffer both produce active=true with all indexed slots null and no GL error; unbind is rejected1282. Empty bindings cannot establish inactivity. Generic validation must not replace the original activity query with that inference.',
        'First completed31pair local original-vs-owned synchronous batch comparison uses the same frozen flush fix in both arms. Query counts2→1, submitmedian2.8→2.0ms, complete skin+certificate+fence+readmedian7.8→7.4ms:5.13percent belowfrozen10percent threshold. Nine realGL/error/context/foreign/lifetime controls and238/238resources pass; local candidate rejected, no ordinary combined trial or production change.',
        'Diagnostic120inputP9596.5305ms is not ordinary qualification and does not erase prior withdrawn132.0286ms failure. Current non-flickering production code remains exact original.'],
    limitations=['N08A1/A2/A3 remainNOT_RUN. No whole-frame or physical-display qualification. N06 listening and N08-01 privileged heap deferrals unchanged.',
                 'Complete local elapsed includes zero-timeout fence polling/callback delays, not pureGPUexecution; median submit and total differences do not isolate a queue duration.'],
    next='Do not spend another optimization trial on cheap indexed reads, generic-only binding shortcuts or the rejected2→1batch candidate. Establish an explicit private submission-state ownership/lifetime contract if eliminating the remaining expensive activity query: ordinary engine-owned begin/end operations must maintain state, generic/untrusted calls must retain authoritative querying, context generation and disposal invalidate the scope, and active-after-delete remains a required negative case. Reuse existing GPU interval diagnostics only within their source/scope limits; avoid repeating them as new evidence.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='flush-guard-scopes-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('flush-guard-scopes-progress-' in e for e in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('测清撤回guard普通路径：727调用/5816嵌套、总9.8ms均值0.01348ms；2908索引读取仅0.7ms，无活动查询/分配分支。120输入/原5控制+新6守恒/13回收通过，诊断P9596.5305不冲销132.0286普通失败。6绑定对照确认索引绑定是触发条件，通用绑定为空不能代替；4实际GL反例确认删除缓冲后active仍真但全部索引为空，禁止据此省掉活动校验。共用冻结flush修复首次完成31对合并检查试验：提交2.8→2.0ms、完整事务7.8→7.4ms仅5.13%，低于事前10%，9控制/238资源回收通过但拒绝采用；生产SHA不变，验收未推进。')
task['implementation']['remaining'][0]='保持现有防闪烁生产路径；新增guard索引查询已证实很小，不能归因为40.95ms延迟差。索引为空也可能active(删除缓冲反例)，不得用便宜读数替代泛型活动校验。2→1同步合并检查完整事务仅5.13%已拒绝。下一步明确内部提交状态所有权/上下文代际/同步有效期/释放失效，验证自有begin/end维护可复用状态、外部调用仍完整查询；不得重复已失败的简单查询/调度候选。继续完整帧/普通输入及各档案资格，A1/A2/A3仍NOT_RUN，N06/N08-01暂缓不变。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),productionChanged=False,localDecision=local['decision'])))
