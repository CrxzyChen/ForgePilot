"""Record rejected direct frame rows and current publication receive timing."""
import datetime,hashlib,json,pathlib,re,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};archives={};substitutions=[]
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for pattern in ['frame-matrix-direct-before-*','frame-matrix-direct-rejected-*']:
 for folder in base.glob(pattern):
  if folder.is_dir():
   for p in folder.iterdir():
    if p.is_file():p=bind(p);archives[sha(p)]=p
def verify(mapping):
 for p,expected in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==expected:bind(p)
  else:
   assert expected in archives,(p,expected)
   q=archives[expected];assert sha(q)==expected
   row=dict(source=p,expectedSha256=expected,snapshot=str(q))
   if row not in substitutions:substitutions.append(row)
contracts=[bind(root/'docs/development/contracts'/name) for name in ['N08-FRAME-MATRIX-DIRECT.json','N08-RENDERER-RECEIVE-PHASES.json']]
contract=read(contracts[0]);profile_contract=read(contracts[1]);restore_path=bind(base/'frame-matrix-direct-rejected-7jtgl342/restoration.json');restore=read(restore_path)
for r in contract['sources']:assert sha(bind(r['path']))==sha(bind(r['snapshot']))==r['sha256']
for r in restore['candidateSources']:assert sha(bind(r['snapshot']))==r['sha256']
gates=[]
for name in ['frame-matrix-direct-original','frame-matrix-direct-borrow','frame-matrix-direct-private','frame-matrix-direct-row-regression','frame-matrix-direct-paired','frame-matrix-direct-window','frame-matrix-direct-input','renderer-receive-input']:
 log=bind(base/(name+'.log'));matches=re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'));assert len(matches)==1,(name,matches)
 path=bind(pathlib.Path(matches[0])/'result.json');g=read(path);assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(path),scope=g['scope'],cases=g['cases']))
by_name={g['name']:g for g in gates};paired=by_name['frame-matrix-direct-paired']['cases'];work=paired[0]['details'];cpu=paired[3]['details'];assert work['removedBorrowWrappers']==6912 and work['unchangedOwnershipQueries'] and all(len(s)==40 for s in cpu['samples'])
assert paired[2]['details']['firstFailureDidNotSeedSlot']
window=by_name['frame-matrix-direct-window']['cases'][0]['details'];assert window['actualPngEqual'] and window['pointerEqual'] and window['devicePngEqual'] and window['ownedAfterClose']==0 and window['sceneRegions']==[672,672,672]
for p in window['paths']:bind(p)
windows=[]
for label,folder in [('direct-matrix-candidate','input-capture-page-prepared-qx3vU4/capture-BVoBZF'),('restored-baseline-receive-diagnostic','input-capture-page-prepared-wu7GXg/capture-f5omTc')]:
 path=bind(base/folder/'result.json');raw=read(path);latency=read(bind(path.parent/'input-latency-analysis.json'));stage=read(bind(path.parent/'input-tail-stage-analysis.json'));timing=read(bind(path.parent/'input-gpu-timing-analysis.json'))
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5 and stage['status']=='ALL120_STAGES_VALIDATED' and len(stage['negativeControls'])==3 and timing['status']=='MEASURED_NOT_QUALIFIED'
 for r in [latency,stage,timing]:verify(r['hashes'])
 animation=timing['animation'];assert animation['queries']['created']==animation['queries']['deleted']==animation['measured'] and not animation['pending'] and not animation['measuredWithoutCompletedFence']
 assert raw['coldReadiness'][-1]['retry'] is False
 windows.append(dict(label=label,raw=str(path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stage['stages'],animation={k:v for k,v in animation.items() if k!='pairs'},initialReadiness=raw['renderReadiness'],resolvedReadiness=raw['coldReadiness'][-1]))
profile_path=bind(base/'input-capture-page-prepared-wu7GXg/capture-f5omTc/renderer-receive-phase-analysis.json');profile=read(profile_path);verify(profile['hashes']);assert profile['rows']==1184 and len(profile['negativeControls'])==5 and profile['status']=='MEASURED_CALLBACKS_NOT_QUALIFIED'
for pattern in ['frame-matrix-direct-*.log','renderer-receive-*.log']:
 for p in base.glob(pattern):bind(p)
bind(base/'prepare-renderer-receive-before-hook-fix.mjs')
for name in ['prepare-renderer-receive-phases.mjs','capture-renderer-receive-phases.mjs','analyze-renderer-receive-phases.py','record-direct-matrix-receive.py']:bind(root/'scripts/engine-product'/name)
previous=bind(base/'frame-matrix-row-progress-r_4jyd4l/result.json');production=[]
for r in profile_contract['sources']:assert sha(bind(r['path']))==r['sha256'];production.append(r)
out=pathlib.Path(tempfile.mkdtemp(prefix='direct-matrix-receive-progress-',dir=base))
report=dict(identity='n08-direct-matrix-receive-progress/1',status='DIRECT_ROWS_REJECTED_BASELINE_RESTORED_RECEIVE_PHASES_MEASURED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=[str(p) for p in contracts],restoration=str(restore_path),productionSources=production,archivedSourceSubstitutions=substitutions,gates=gates,work=work,cpu=cpu,windows=windows,receivePhases=dict(path=str(profile_path),**{k:v for k,v in profile.items() if k not in ['hashes','identity']}),findings=[
 'Direct-row candidate stored first successfully admitted resolver once per frame and common private matrices directly in Map, retaining wrapper fallback for other resolvers and generic rows. Full values/reports/aliases/mutable/failure/capacity/byte bounds were unchanged; first failure did not claim resolver identity. Actual6912wrapper objects per6frames removed, but40pairedCPU medians0.65789375vs0.65756875ms are neutral andP950.80125vs0.8191375ms does not show benefit.',
 'Original frame/private/borrow suites plus unchanged previous work assertions passed; the previous Map observer was extended only to recognize direct Float32 entries as rows, with originalcounts unchanged. Exact old counter archived. Wholewindow PNG/main/shadow/input/Scene/idle/actualdevice/retirement passed, as did targetedtypes/lint. Ordinary120input120.1054msFAIL showed no benefit relative to separate106.6641ms baseline. Candidate rejected; production FrameMatrixCache andpreviouscounter restored byte-for-byte, experimental harnesses archived. This is source restoration only.',
 'Current V8 onmessage sample weight motivated bounded disjoint receive profiling in an isolated ordinary build. Production files unchanged. Clocked existing callback stages: expand,applyRuntimePublication,ownRenderPayload,layoutcommit,publish,ack andremainder. Atmost2048rows, actual1184rows/Ticks617to1560. Allsum/order/cap and5negativecontrols passed. Handler elapsedmedian0.9/P951.2/max9.9ms; applymedian0.4/P950.5ms,ownmedian0.5/P950.6/max9.4ms. Expand/publish/ack P95around0.1ms. One rareown spike is not proof ofGC.',
 'Receive callback timing excludes deserialization andeventloop wait before JSentry. These measurements do not explain the tens-of-ms input wait by callback CPU alone, nor prove transport/queue latency is small. Keep total996ms across1184callbacks separate fromper-input timing. Diagnostic120inputP95123.512msFAIL is instrumented, not an unprofiled qualification. All240inputs retained originalpixel/identity/ledger/audio/source and13processretirement; animation queries were allmeasured/paired/retired.',
 'First receive diagnostic build failed a downstream literal hook-anchor assertion before Electron launched. Its exact script/log remain. Revised insertion preserves expected hook/append literals andadds source-bound transforms; final method records9publication-related edits. No application admission,ackorder,errorpath,queue,quality orGPUvalidation changed.'
 ],next='Stop matrix-wrapper and receive-admission micro-optimizations without new evidence. Split actual selected-skin validation callback into readbackScratch clearing, GPU getBufferSubData, full16-lane numericvalidation/bounds andpublication/cleanup, using bounded diagnostic observations with the current ordinary input. Preserve all fields/errors/tolerances, pending whole-picture andcandidate ownership. Only consider off-main numeric work after measuring its share and freezing worker transfer/memory/lifecycle semantics; do not implement a worker speculatively or weaken validation.',limitations=['N08-02 IMPLEMENTING; allthreeacceptance NOT_RUN. Current unprofiled adopted baseline106.6641msFAIL; fullframe/default-path/crossprofile/physicalscanout/memory qualification remains incomplete.','N06listening andadministratorheapterminal deferrals unchanged; noinstallation/publication/packaging oruserclientreplacement.'],hashes=hashes)
result=out/'result.json';result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('direct-matrix-receive-progress-' in p for p in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('帧矩阵直接Map值候选少6912包装对象/6帧，但40组配对CPU中位0.657894/0.657569ms基本持平，普通120输入P95=120.1054ms仍FAIL；完整回归/整窗/设备/回收通过后仍按冻结源码撤回，保留上一轮有效借用行优化。新增当前发布接收分段诊断1184回调：总中位0.9ms/P95 1.2ms，准入0.4/0.5ms、所有权处理0.5/0.6ms；总时间不含JS回调前反序列化及排队，不能归因整个输入等待。诊断输入123.512msFAIL，完整240输入与回收保留；计时总和/顺序/容量和5项负对照通过。首轮构建hook锚点失败及修正脚本均归档。')
task['implementation']['remaining'][0]='继续解决普通输入106.6641ms超100ms：停止无收益的矩阵包装/发布准入微调。下一步拆分实际selected-skin完整验证回调的scratch清空、GPU getBufferSubData、16字段数值验证/边界与发布清理耗时，用有界普通输入诊断确定占比；先保留全部字段/容差/错误/旧图等待和候选生命周期，再判断是否需要把数值工作移离输入线程，未经实测与传输/内存/生命周期合同不增加Worker。保持所有GL检查、2次预检查、正常合成、质量/规模/预算与设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),sources=len(production))))
