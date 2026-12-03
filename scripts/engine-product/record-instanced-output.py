"""Bind instanced controller integration, unchanged references, failures and ordinary input windows."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def archive(p):
 p=bind(p);archives[sha(p)]=p
for pattern in ['instanced-output-before-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():archive(p)
for name in ['instanced-output-check-before-growth-oracle-fix.mjs','check-instanced-output-before-growth.mjs','instanced-arena-before-state-check.mjs','check-instanced-arena-admission-before-capacity.mjs']:archive(base/name)
def verify(mapping):
 for p,expected in mapping.items():
  if sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];assert sha(q)==expected
   row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contract_path=bind(root/'docs/development/contracts/N08-INSTANCED-CONTROLLER-OUTPUT.json');contract=read(contract_path);previous=bind(root/contract['baseline'])
gates=[]
for name,expected in [('instanced-arena-admission','PASS'),('instanced-output-gpu','PASS'),('instanced-output-numerical','PASS'),('instanced-output-growth','FAIL'),('instanced-arena-capacity','PASS'),('instanced-output-growth-fixed','PASS'),('instanced-output-window','PASS'),('instanced-output-original-async','PASS'),('instanced-output-original-contiguous','PASS'),('instanced-arena-state','PASS'),('instanced-output-tail','PASS'),('instanced-output-repeat','PASS'),('instanced-output-standard','PASS')]:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']==expected and not g['skips'] and not g['changedInputs'];assert bool(g['failures'])==(expected=='FAIL')
 assert all(c['status'] in ['PASS','FAIL'] for c in g['cases'])
 if expected=='PASS':assert all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),status=expected,scope=g['scope'],cases=g['cases'],failures=g['failures']))
by_name={g['name']:g for g in gates}
gpu=by_name['instanced-output-growth-fixed']['cases'][0]['details'];assert len(gpu['cases'])==10 and len(gpu['rangeCases'])==5 and gpu['fullOutputValidation'] and gpu['blockingWaits']==0
assert gpu['actualFieldsCompared']==3145728 and gpu['multichunkFieldsCompared']==6291456 and gpu['rangeCases'][-1]['fields']==6287360
assert gpu['ownedAfterClose']==0 and gpu['pool']['residentGpuPayloadBytes']==gpu['pool']['residentInstancingCpuBytes']==0
numerical=by_name['instanced-output-numerical']['cases'][0]['details'];assert numerical['comparisons']==150 and numerical['fields']==921600 and numerical['ownedAfterClose']==0
admission=by_name['instanced-arena-state']['cases'][0]['details'];assert admission['negativeCases']==6 and admission['foreignGlStateRestored'] and admission['ownedAfterClose']==0 and admission['capacitySplit']==dict(capacity=2,instances=3,submissions=2)
for name in ['instanced-output-original-async','instanced-output-original-contiguous']:
 details=by_name[name]['cases'][0]['details'];assert len(details['cases'])==10 and details['ownedAfterClose']==0
window=by_name['instanced-output-window']['cases'][0]['details'];assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
before,game,scene=[read(bind(p)) for p in window['paths']]
for sample in game['samples']:
 g=sample['selected']['gpu'];assert g['instancedOutputs']==32*g['instancedSubmissions'] and g['copiedOutputBytes']==0 and g['residentStagingGpuBytes']==0
 assert sample['visibility']['mainSubmissions']>0 and sample['visibility']['shadowSubmissions']>0
work=game['samples'][-1]['selected']['gpu'];assert work['instancedSubmissions']==12 and work['instancedOutputs']==384 and work['residentInstancingCpuBytes']==work['residentInstancingGpuBytes']==1056768
windows=[]
for label,folder,all120,budget in [('all120-first','capture-44SjKQ',True,'FAIL'),('all120-repeat','capture-12ry15',True,'PASS'),('standard-first20-trace','capture-cyYfdY',False,'FAIL')]:
 path=bind(base/'input-capture-page-prepared-DDDnod'/folder/'result.json');raw=read(path);latency=read(bind(path.parent/'input-latency-analysis.json'))
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']==budget and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
 verify(latency['hashes']);row=dict(label=label,raw=str(path),input=latency['upperBoundMs'],budget=budget,commits=latency['commits'],initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]);assert raw['coldReadiness'][-1]['retry'] is False
 if all120:
  stage=read(bind(path.parent/'input-tail-stage-analysis.json'));timing=read(bind(path.parent/'input-gpu-timing-analysis.json'))
  assert stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3 and timing['status']=='MEASURED_NOT_QUALIFIED' and len(timing['negativeControls'])==10
  assert timing['animation']['queries']['created']==timing['animation']['queries']['deleted'] and not timing['animation']['pending'] and timing['animation']['measuredWithoutCompletedFence']==([] if label=='all120-first' else [158])
  verify(stage['hashes']);verify(timing['hashes']);row.update(stages=stage['stages'],animation={k:v for k,v in timing['animation'].items() if k!='pairs'})
 windows.append(row)
production=[dict(path=str(bind(r['path'])),sha256=sha(r['path'])) for r in contract['sources']]
erasure=read(bind(base/'instanced-output-type-erasure.json'));assert erasure['identical'] and erasure['afterSha256']==sha(root/erasure['after'])
for p in base.glob('instanced-*.log'):bind(p)
for name in ['check-instanced-output.mjs','check-instanced-output-window.mjs','check-instanced-output-numerical.mjs','check-instanced-arena-admission.mjs','record-instanced-output.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='instanced-output-progress-',dir=base))
report=dict(identity='n08-instanced-output-progress/1',status='ORDINARY_INSTANCED_OUTPUT_IMPLEMENTED_INPUT_NOT_STABLY_QUALIFIED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract_path),productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,workEvidence=dict(before=before['samples'][-1]['selected']['gpu'],current=work,mainAndShadow=game['samples'][-1]['visibility']),findings=[
 'Ordinary selectedSkinModelsTransaction uses beginAsyncInstancedBatch. Stable grouping by admitted private kernel retains original lease order and bounded contiguous readback. All eight influence terms and morph/normal arithmetic remain; no SDK, IR, game-specific branch, scheduler or composition setting change.',
 'Actual 128 outputs share four instance submissions per pose instead of 128 separate draws. Palette packing uploads128KiB vs32KiB per pose plus1KiB weights; the four-kernel fixture adds1,056,768 resident bytes each on CPU and GPU. Fixed lazy capacity is bounded by256 and actual texture height. These costs are charged before allocation, not hidden by submission counters.',
 'Original individual and contiguous regression assertions pass unchanged. Instanced strict3,145,728 fields and bounded6,291,456 plus6,287,360 fields pass; separate150 numerical cases/921,600 fields preserve exact finite/signedzero bits and nonfinite class plus validation/bounds parity, including dense weights, extreme/degenerate palettes and transformed morph with different instance weights.',
 'Actual capacity2 splits3 instances into2 submissions, six ownership/context/size/disposed negatives pass, and foreign VAO/divisor/TF/indexed binding/program/textures/unpack/buffer/discard state is restored. Existing-kernel growth budget rejects before allocation; partial warmup failure and cancellation retain old outputs and charge retained resources. All tracked resources retire exactly once.',
 'The first added growth assertion incorrectly compared x against translation while omitting morph displacement. Its failed gate and exact script are retained; replacement compares every field against captured old bytes. Initial lint found unbound static method references; explicit this:void fixes it and emitted JavaScript is byte-identical. An initial Python read used system GBK and failed before any pool edit. The first report assertion incorrectly expected every measured query to have a completed validation fence; repeat query158 is explicitly unpaired in the source analyzer and is now retained as such. Two analyzer invocations were mistakenly started before prerequisite analysis files existed; sequential rerun completed without source or raw-data changes.',
 'Frozen/current wholewindow main/normal/tangent/outline/shadow PNG, Game pointer/Scene672regions,5200ms idle and actual device loss/restore pass. Three snapshots retain384 logical outputs with12 actual instance submissions; zero gather copies,672 main and672 shadow submissions, all fences and GPU resources retired.',
 'First all120 diagnostic inputP95=113.1028ms FAIL; repeat97.9366ms PASS; standard first20-trace inputP95=106.6656ms FAIL. All360 samples preserve pixel/sequence/ledger/warmup and13-process retirement. Animation GPU medians0.57344/0.568832ms versus prior contiguous4.645376/4.60032ms, with155+158 queries measured and retired; repeat query158 had a result but no completed validation fence in the observation window, so only157 repeat samples are paired with validation. This unmatched sample is retained explicitly. Input is not consistently under100ms; no default/fullframe/physical qualification is inferred.',
 'Initial pre-ready one-pixel viewport retry remains explicit and resolves before measurement. Owner reports no wholeStudio flicker; normal composition remains unchanged.'],next='Keep verified instanced ordinary integration. Profile remaining main/shadow GPU, host callbacks and publication-to-draw scheduling on the current source; current animation GPU median is below1ms, while per-input measured callbacks P95 remains about41-42.5ms and frame-to-draw P95 about43-45ms. These are different intervals and quantiles, not additive or pure queue costs. Reduce a measured ordinary-path cost before another qualification attempt; preserve2prechecks,quality,scale,budget,fulloutputvalidation and device deferrals.',limitations=['N08-02 remains IMPLEMENTING with all three acceptance NOT_RUN; one97.94ms window does not override113.10/106.67ms failures. Fullframe,default-path input,crossprofile,physical scanout and memory qualification remain incomplete.','N06 listening remains owner-deferred; administrator heap terminal dependency remains. No installation,publication,packaging or replacement of the user client.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('instanced-output-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('普通 controller 路径按私有输入 kernel 合批，128 份输出降为4次实例提交，保持原租约顺序、8项权重及完整校验。原两条路径与新路径范围/生命周期检查通过；新数值检查150例、921600字段严格一致。实际容量拆分、外部 GL 状态、资源增长预算/部分失败/取消计费、整窗主画面与阴影像素、5.2秒空闲、设备恢复和回收通过。每个CPU/GPU新增1056768字节驻留，palette上传每姿态由32KiB增至128KiB，已计入预算。两轮动画GPU中位数0.57344/0.568832ms；120输入P95分别113.1028 FAIL、97.9366 PASS，常规采样106.6656ms FAIL，仍未稳定满足100ms。保留漏算morph的测试断言失败及修正、lint类型修正和完整证据，未宣称全面性能资格。')
task['implementation']['remaining'][0]='保留已验证的普通实例合批；动画GPU中位数已低于1ms，转查当前主画面/阴影GPU、CPU回调和发布到绘制调度成本。当前每输入累计回调P95约41-42.5ms，frame-to-draw P95约43-45ms，区间不同不可相减或累加分位数。先减少实测普通路径成本，再验证100ms稳定资格；保留113.10/106.67ms失败与97.94ms单窗通过，保持无闪烁配置、2次预检查、质量/规模/预算、完整输出校验及跨档位/物理呈现/内存设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows),sources=len(production))))
