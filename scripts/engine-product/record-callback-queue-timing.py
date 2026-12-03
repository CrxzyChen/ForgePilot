"""Record passive queue evidence and the rejected message-task counterfactual."""
import datetime,hashlib,json,math,pathlib,shutil,statistics,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
 p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(mapping):
 for p,h in mapping.items():
  if pathlib.Path(p).is_file() and sha(p)==h:bind(p)
  else:
   assert h in archives,(p,h)
   row=dict(source=p,sha256=h,snapshot=str(archives[h]))
   if row not in substitutions:substitutions.append(row)
def stats(v):
 a=sorted(v);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else dict(samples=0)
contract=bind(root/'docs/development/contracts/N08-CALLBACK-QUEUE-TIMING.json');spec=read(contract)
message_contract=bind(root/'docs/development/contracts/N08-MESSAGE-PREPARATION-CLOCK.json');message=read(message_contract)
candidate=read(bind(base/'message-preparation-candidate-dmyh13xo/sources.json'))
for row in spec['sources']+message['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
for file in [base/'callback-queue-observer-before-const.ts',base/'message-preparation-before-_djlf2zw/clock-before-method-binding.ts',base/'message-preparation-before-_djlf2zw/prepare-callback-queue-before-owned-clock.mjs']:
 archives[sha(bind(file))]=file
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
for p in ['studio/electron/renderer/viewport-preparation-clock.ts','scripts/engine-product/check-message-preparation-clock.mjs','scripts/engine-product/check-message-preparation-window.mjs']:assert not (root/p).exists()
gates=[]
for name,folder,count in [
 ('passive-observer','callback-queue-observer/run-X0sTw3',3),
 ('message-clock','message-preparation-clock/run-0p7IzA',3),
 ('original-scheduler','presentation-scheduler/run-mwcYmZ',3),
 ('original-owner','viewport-scheduler-owner/run-p7BFJO',2),
 ('original-early','early-candidate-scheduler/run-CKKF5l',2),
 ('actual-window','message-preparation-window/run-0qJeZa',2),
 ('before-input','input-tail-trace/run-ewWwna',1),
 ('message-input','input-tail-trace/run-ozWDih',1),
 ('restored-input','input-tail-trace/run-IGmeiR',1)]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases'])
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
windows=[]
for label,folder,p95,queries,jobs in [
 ('before','input-capture-page-prepared-ywphOZ/capture-PW4Xcu',109.428,184,2527),
 ('message-candidate','input-capture-page-prepared-ZSsYGV/capture-0zE7oA',134.3145,164,2570),
 ('restored','input-capture-page-prepared-ywphOZ/capture-yLwJUf',105.3961,170,2414)]:
 p=bind(base/folder/'result.json');raw=read(p);parts=[]
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
 assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 assert raw['finalRuntime']['status']=='paused' and 'hostScheduleOverload' not in raw['finalRuntime']
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','callback-queue-analysis']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);parts.append(a)
 latency,stages,gpu,queue=parts
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5 and abs(latency['upperBoundMs']['p95']-p95)<.001
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 assert queue['status']=='ALL_CALLBACK_EXECUTIONS_PAIRED_NOT_QUALIFICATION' and len(queue['negativeControls'])==7 and queue['jobs']==jobs and queue['pendingAtStop'] and len(queue['startBoundary'])==2
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured']==queries and a['queries']['live']==0 and not a['pending'] and not a['measuredWithoutCompletedFence']
 rows=raw['presentationInputTrace']['callbackQueue']['rows'];frames=[r for r in rows if r['kind']=='frame' and 'endedAt'in r];inside=[];outside=[]
 for r in rows:
  if r['kind']!='task' or r['delay']!=0 or 'endedAt' not in r:continue
  matches=[f for f in frames if f['startedAt']<=r['queuedAt']<=f['endedAt']]
  (inside if matches else outside).append(r['startedAt']-r['queuedAt'])
 windows.append(dict(label=label,raw=str(p),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],retirement=raw['retirement'],stages=stages['stages'],queue=queue,zeroDelayQueueOrigin=dict(insideFrame=stats(inside),outsideFrame=stats(outside)),animation={k:v for k,v in a.items() if k!='pairs'}))
previous=bind(base/'whole-frame-gpu-progress-ktb5kiws/result.json');verify(read(previous)['hashes'])
for prefix in ['callback-queue','message-preparation']:
 for p in base.glob(prefix+'*.log'):
  if not p.name.endswith('-record.log'):bind(p)
for name in ['callback-queue-observer.ts','check-callback-queue-observer.mjs','prepare-callback-queue-timing.mjs','analyze-callback-queue.py','record-callback-queue-timing.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='callback-queue-progress-',dir=base))
report=dict(identity='n08-callback-queue-progress/1',status='QUEUE_OBSERVER_VALIDATED_MESSAGE_CANDIDATE_REJECTED_BASELINE_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),messageContract=str(message_contract),production=spec['sources'],candidate=candidate,gates=gates,windows=windows,archivedSourceSubstitutions=substitutions,
 findings=['Passive4096job observer forwards existing callback handles/arguments/return/errors/cancellation without additional tasks or polls. Three lifecycle/capacity checks and7data corruption controls pass.2527/2570/2414job records pair every completed RAF/prepare to original scalar spans, with zerooverflow. Two start-boundary jobs each and2/1/1pending-at-stop jobs remain explicit.',
 'Before candidate,952zero-delay timer tasks queued median3.5/P954.7ms;RAF953queued median12.5/P9517.2ms. Queue time is not timer-clamp or OS-scheduling causality. A real counterfactual used owned MessageChannel only for delay0, retained4mssecond preparation and two-attempt cap, and closed/cancelled resources on owner disposal.',
 'Candidate original scheduler3/owner2/early2cases, privateclock3cases and actualwindow2cases pass. Real3PNGs/pointer/Scene/idle/resize/device/GPUretirement unchanged. Port closing/stale delivery/error cleanup verified through injected platform; actual ordinary window validates browser integration, not an independent heap-leak qualification. Typecheck/lint passed after preserving two initial lint failures and exact source snapshots.',
 'Message implementation is present in the actual built renderer.942zero-delay message tasks still queued median3.5/P954.7ms. Inside-RAF and outside-RAF subgroups show no useful reduction. No proof the timer mechanism itself causes the wait; do not blindly change polling or quality.',
 'Original120input before109.428msFAIL,message134.3145msFAIL,byte-restored105.3961msFAIL. Originalpixel/ledger/audio/13processretirement passes all3windows;184/164/170animation queries fully measured/paired/deleted. Candidate was not adopted, scheduler and diagnostic adapter restored exactly; new product clock and candidate-only tests archived and removed from live sources. Normal no-flicker composition remains.',
 'Restored timer wait median2.2/P954.7ms demonstrates run variability; do not claim every callback suffers a fixed3.5ms delay. No N08-02 qualification promoted.'],
 next='Use bounded browser task/rendering timeline attribution around the existing queued-to-start intervals, covering task execution, publication/React work,style/layout/paint and compositor handoff. Correlate renderer clocks explicitly; distinguish actual JS/rendering work from unobserved scheduler gaps. The message counterfactual rules out assuming setTimeout replacement alone solves input. Do not add callbacks,polls,lower load or relax budget.',
 limitations=['N08-02 IMPLEMENTING/allthreeacceptanceNOT_RUN;ordinary100msinput andcompleteframe16.7ms qualification remain incomplete.','N06listening/N08-01privilegedheap deferrals and prior failures retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('callback-queue-progress-' in e for e in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成4096任务被动排队观察：原句柄/参数/返回/异常/取消不变，3生命周期及7负控通过；三轮2527/2570/2414任务全部已执行回调与原标量事件配对，零溢出，起始2任务及末尾2/1/1待执行任务保留。基线952个0ms任务排队中位3.5/P95 4.7ms后试验MessageChannel首检查，第二次4ms和2次上限不变。原scheduler3/owner2/early2、新clock3及真实整窗2用例通过，完整PNG/输入/Scene/闲置/设备/回收一致；两个lint失败及修正留档。但实际构建942个消息任务仍中位3.5/P95 4.7ms，RAF内外分组均无改善；普通输入109.428/134.3145/恢复105.3961ms均FAIL，候选已归档，生产scheduler及观察构建适配器精确恢复，新产品clock和专用测试从活跃源移除。184/164/170查询全测量配对删除，三轮13进程退休；不能把排队归因为定时器钳制，下一步定位这些间隔中的浏览器任务/绘制工作。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms，生产仍为lv5tJF阴影准备版本；排队诊断构建ywphOZ可复用。MessageChannel候选未改善0ms任务排队且输入134.3145ms，对照109.428/105.3961ms，已撤回；勿重复更换派发API或增加轮询。下一步用有界浏览器任务/渲染时间线关联既有queued→start间隔，定位发布/React/样式布局/paint/合成等实际工作与未观察调度间隙，显式时钟映射，不将队列时间直接当钳制、OS或GPU延迟。保持正常合成/READ/全部校验/2预检查和全部失败/边界，N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
