"""Bind ordinary production integration, lifecycle checks and every retained input outcome."""
import concurrent.futures,functools,hashlib,json,os,pathlib,re,tempfile
root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'));key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={};archives={}
def include(p):hashes[str(p)]=sha(p)
for name in ['production-overlap-before-c0vch0du','input-refresh-before-p3tbrfdo','input-publication-before-ajc32l3x','input-presentation-before-_qpwie_o']:
 p=root/'artifacts/engine-product/N08'/name/'result.json';include(p)
 for row in read(p)['sources']:
  assert sha(row['snapshot'])==row['sha256'];archives[(key(row.get('path',row.get('source'))),row['sha256'])]=row['snapshot'];include(row['snapshot'])
for source,snapshot in [
 ('scripts/engine-product/check-production-publication-lifecycle.mjs','check-production-publication-lifecycle-first.mjs'),
 ('scripts/engine-product/check-production-publication-lifecycle.mjs','check-production-publication-lifecycle-prelint.mjs'),
 ('scripts/engine-product/prepare-studio-schedule-timeline.mjs','prepare-studio-schedule-timeline-line-ending-failure.mjs'),
 ('scripts/engine-product/capture-input-presentation-trace.mjs','capture-input-presentation-trace-first.mjs')]:
 p=root/'artifacts/engine-product/N08'/snapshot;archives[(key(source),sha(p))]=str(p);include(p)
def bind(mapping):
 with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,[p for p in mapping if pathlib.Path(p).exists()]))
 for p,h in mapping.items():
  if pathlib.Path(p).exists() and sha(p)==h:include(p)
  else:
   archived=archives.get((key(p),h));assert archived and sha(archived)==h,(p,h);include(archived)
previous='artifacts/engine-product/N08/publication-overlap-progress-zd2y0ylg/result.json';prior=read(previous);bind(prior['hashes']);include(previous)
gate_paths=[
 'artifacts/engine-functional/N08/production-publication-owner/run-dKHgjU/result.json',
 'artifacts/engine-functional/N08/production-publication-lifecycle/run-okgOjR/result.json',
 'artifacts/engine-functional/N08/production-publication-lifecycle/run-VajWWH/result.json',
 'artifacts/engine-functional/N08/production-publication-lifecycle/run-TJVFEa/result.json',
 'artifacts/engine-functional/N08/production-publication-audio/run-JXkMId/result.json',
 'artifacts/engine-functional/N08/production-publication-audio/run-Wb2OhK/result.json',
 'artifacts/engine-functional/N08/input-command-refresh/run-3gC9T0/result.json',
 'artifacts/engine-functional/R16/workspace-command-bridge/run-t3TnN6/result.json',
 'artifacts/engine-functional/N08/input-presentation-priority/run-B2fJ6B/result.json',
 'artifacts/engine-functional/N08/input-composed-marker/run-SDvU1q/result.json',
 'artifacts/engine-functional/N08/input-composed-marker/run-buwwZP/result.json',
 'artifacts/engine-functional/N08/ordinary-input-entry/run-oQfGgU/result.json',
 'artifacts/engine-functional/N08/input-capture-page/run-N7E2PX/result.json',
 'artifacts/engine-functional/N08/input-presentation-trace/run-io0jbp/result.json',
 'artifacts/engine-functional/N08/input-presentation-trace/run-ex2PTF/result.json',
 'artifacts/engine-functional/N08/input-presentation-trace/run-EEJqnm/result.json',
]
# This file is run only after the current finite collector is terminal.
latest_log=root/'artifacts/engine-product/N08/input-parallel-observer.log';text=latest_log.read_text(encoding='utf8');match=re.search(r'(D:\\game-creator\\artifacts\\engine-functional\\N08\\input-parallel-observer\\run-[A-Za-z0-9]+)',text);assert match;gate_paths.append(str(pathlib.Path(match[1])/'result.json'))
gates=[]
for p in gate_paths:
 g=read(p);assert g['skips']==g['changedInputs']==[];assert len(g['failures'])==sum(c['status']=='FAIL' for c in g['cases'])
 bind(g['hashes']);bind(g.get('artifactHashes',{}));include(p);gates.append(dict(path=p,status=g['status'],cases=[dict(id=c['id'],status=c['status']) for c in g['cases']]))
extra=['artifacts/engine-product/N01/studio-Vse68b/result.json','artifacts/r10-native-studio-save-control-v1/run-OzFylA/result.json','artifacts/r10-native-studio-scene-v1/run-yfBuoA/result.json','artifacts/engine-product/N02/latest-presentation-eHiJhy/result.json','artifacts/engine-product/N02/ordinary-reliable-C61YTy/result.json']
for p in extra:
 r=read(p);assert r['status']=='PASS';bind(r.get('hashes',{}));bind(r.get('artifactHashes',{}));include(p)
prepared_names=['studio-engine-profile-prepared-eBCNHo','input-composed-marker-prepared-EDYc23','studio-engine-profile-prepared-4Fa1Tt','input-composed-marker-prepared-IoyrNJ','input-capture-page-prepared-Ep5ddk','studio-engine-profile-prepared-HxhmhR','input-composed-marker-prepared-C7xkRo','input-capture-page-prepared-hiqWXo','studio-engine-profile-prepared-Z9n82W','input-composed-marker-prepared-jITBsI','input-capture-page-prepared-63g7p7']
windows=[]
for name in prepared_names:
 path=root/'artifacts/engine-product/N08'/name/'prepared.json';r=read(path)
 for field in ['sourceHashes','artifactHashes','projectHashes']:bind(r[field])
 include(path)
 for capture in path.parent.glob('capture-*/result.json'):
  r=read(capture);include(capture);samples=[i for i in r.get('inputs',[]) if i.get('accepted')]
  windows.append(dict(raw=str(capture),status=r['status'],warmup=r.get('warmup'),overload=r.get('failedRuntime',{}).get('hostScheduleOverload'),inputs=len(samples),inputSummary=r.get('inputSummary'),exit=r.get('exit'),cleanupExit=r.get('cleanupExit'),forcedCleanup=r.get('forcedCleanup'),retirement=r.get('retirement')))
  analysis=capture.parent/'input-latency-analysis.json'
  if analysis.exists():a=read(analysis);bind(a['hashes']);include(analysis)
  for name2 in ['schedule-timeline.json','ledger.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']:
   p=capture.parent/name2
   if p.exists():include(p)
for prefix in ['production-overlap','input-refresh','input-priority','input-store','ordinary-input-entry','input-capture-page','input-parallel-observer']:
 for p in (root/'artifacts/engine-product/N08').glob(prefix+'*.log'):include(p)
for p in ['studio/workspace/committed-publication-owner.ts','studio/workspace/runtime-control-service.ts','studio/electron/workspace-command-bridge.ts','studio/electron/renderer/workbench-runtime-store.ts']:
 include(p)
for name in ['check-production-publication-owner.mjs','check-production-publication-lifecycle.mjs','check-production-publication-audio.mjs','check-input-command-refresh.mjs','check-input-presentation-priority.mjs','prepare-production-publication-overlap.mjs','prepare-studio-schedule-timeline.mjs','capture-ordinary-input-entry.mjs','prepare-input-capture-page.mjs','capture-input-page-pixel.mjs','capture-input-presentation-trace.mjs','capture-input-parallel-observer.mjs','analyze-input-latency.py']:
 include(root/'scripts/engine-product'/name)
for name in ['N08-PRODUCTION-PUBLICATION-OVERLAP','N08-INPUT-COMMAND-REFRESH','N08-ORDINARY-INPUT-ENTRY','N08-INPUT-CAPTURE-PAGE','N08-INPUT-PUBLICATION-PRIORITY','N08-INPUT-PRESENTATION-PRIORITY','N08-INPUT-PRESENTATION-TRACE','N08-INPUT-PARALLEL-OBSERVATION']:include(root/'docs/development/contracts'/(name+'.json'))
include(__file__)
latest=[w for w in windows if w['raw'].endswith(read(gate_paths[-1])['cases'][0].get('details',{}).get('raw','__NO__'))]
# Store every raw outcome; narrow budget conclusions are taken from the validated latest analysis, never gate PASS alone.
collected=[read(pathlib.Path(w['raw']).parent/'input-latency-analysis.json') for w in windows if (pathlib.Path(w['raw']).parent/'input-latency-analysis.json').exists()]
record=dict(identity='n08-production-publication-progress/1',status='PRODUCTION_INTEGRATED_INPUT_QUALIFICATION_PENDING',qualification='NOT_RUN',previous=previous,supersededMutableArtifacts=prior.get('supersededMutableArtifacts',[]),gates=gates,existingChecks=extra,windows=windows,inputAnalyses=[{k:v for k,v in a.items() if k!='hashes'} for a in collected],
 implementation=['Ordinary scheduled control owns one complete committed summary, dispatches next native request before draining it, never coalesces reliable outputs, and retains fallback/stop/failure ownership.','Accepted input commits publish immediately in main; renderer store immediately notifies presentation only for same-session/generation/audit applied-count growth. Background frames still coalesce and overlap.','Generic runtime.input no longer refreshes authoring/SCM twice; existing WorkspaceCommandResult and current command snapshot remain intact. Workbench actual runtimeInput identity checks retained.'],
 validation=['Owner3cases; current real NativeStudioRuntime6lifecyclecases;32actual alternatingaudio transitions matchmanual byte-for-byte immutablepayloads; scene/save/scheduler regression retained.','Existing latestpresentation5cases, ordinary reliableoutputs4cases, inputstore3cases and inputcommand2cases pass. TypeScript and targetedlint pass.','Fullwindow measurements retain original600warmup120input100ms budget, actualdecodedcompositorPNG, completeworldledgers and13PIDnormalretirement where present. CollectionPASS is not budgetPASS.'],
 failures=['First new lifecyclefixture used a nonselectedscene:0/5; corrected toinstalledmanifest default, retaining source and failures.','Diagnostic build line-ending expansion broke exact observer hook; failed source/log preserved, corrected line endings without engine change.','Two input-priority windows overloaded before600warmup atTick121/131; first cleanup exited1 while inspector remained attached. Collector now closes inspector before failure retirement; second cleanup exited0. Neither counts as input validation.','Original genericinput windows overloadedatTick654/796; retained. ExistingCDPobserver120sampleP95=203.7709ms andcapturePageobserverP95=161.1625ms both fail. After main/storeinputpriority,serialobserverP95=130.2132ms stillfails. No subtraction ofobservercost.'],
 limitations=['N08-02 allacceptanceNOT_RUN; onlymixedDPI1inputnarrowmeasurement here; crosspreset/DPI/repetitions and fullframequalification remain.','Audio listening remainsuserdeferred. Elevatedheapterminal hasnotbeenprovided; donotrelabelheap/GPUdevices measured.','No installation,publication,packaging,clientreplacement orhistoricalplanresumption.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);assert not any('production-publication-progress-' in p for p in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='production-publication-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('发布重叠已集成普通生产路径：单槽完整发布、下一请求发出后排空、16ms回退、失败仍核对在途提交、停止必回收；6组真实会话生命周期及32次音频启停逐Tick对照通过。输入提交在主进程和renderer store即时通知，后台Tick保留重叠/RAF合并；runtime.input移除重复Git刷新。普通120输入完成多轮真实合成像素验证，原失败、采样器开销和预算结果分别保留，不能以采样PASS代替100ms资格。')
task['implementation']['remaining'][0]='普通生产发布重叠及生命周期已补齐，继续按本轮结构化输入分析确认100ms预算、复测稳定性并推进整帧/跨档位/DPI资格。保留通用workspace.execute输入与实际Workbench runtimeInput入口区别、完整600热身120样本、像素观测全耗时、冷启动过载失败及所有设备暂缓，不把窄范围采样或绘制提交当成完整验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),boundFiles=len(hashes))))
