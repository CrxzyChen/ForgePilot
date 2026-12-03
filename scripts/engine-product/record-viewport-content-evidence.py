"""Bind the content dependency implementation and observed qualification limits."""
import datetime,hashlib,json,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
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
   a=bind(archives[h]);r=dict(source=p,sha256=h,snapshot=str(a))
   if r not in substitutions:substitutions.append(r)
contract=bind(root/'docs/development/contracts/N08-VIEWPORT-CONTENT-DEPENDENCIES.json');spec=read(contract)
for p in (base/'viewport-content-before-7rt4_ky5').iterdir():
 if p.is_file():archives[sha(p)]=p;bind(p)
for r in spec['sources']:
 assert sha(r['snapshot'])==r['sha256'];archives[r['sha256']]=pathlib.Path(r['snapshot'])
 if not r['path'].endswith('EngineViewport.tsx'):assert sha(bind(r['path']))==r['sha256']
previous=bind(root/spec['baseline'])
entries=[('original-frame-source',root/'artifacts/engine-functional/R16/viewport-frame-source-unit/run-Q5gFxc/result.json',3),('private-port-final',root/'artifacts/engine-functional/N08/viewport-content-unit/run-f3YmOz/result.json',1),('private-window-final',root/'artifacts/engine-functional/N08/viewport-content-window/run-96Fj0C/result.json',2),('first-input',root/'artifacts/engine-functional/N08/input-tail-trace/run-RrQYCR/result.json',1),('control-input',root/'artifacts/engine-functional/N08/input-tail-trace/run-Er48f8/result.json',1),('final-input',root/'artifacts/engine-functional/N08/input-tail-trace/run-Xnq4Ku/result.json',1),('module-dependencies',root/'artifacts/r10-architecture/P68-01/run-gGvlmb/result.json',4)]
gates=[]
for name,p,count in entries:
 g=read(bind(p));assert g['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs'] and len(g['cases'])==count and all(c['status']=='PASS' for c in g['cases']);verify(g['hashes']);verify(g.get('artifactHashes',{}));gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
failures=[]
for group,run in [('viewport-content-unit','run-hq4VvS'),('viewport-content-unit','run-tyrVNw'),('viewport-content-window','run-Vfe92w'),('viewport-content-window','run-vZ8JbU')]:
 p=bind(root/'artifacts/engine-functional/N08'/group/run/'result.json');g=read(p);assert g['status']=='FAIL' and len(g['failures'])==1;verify(g['hashes']);verify(g.get('artifactHashes',{}));failures.append(dict(path=str(p),failures=g['failures']))
windows=[]
for name,folder in [('first-candidate','input-capture-page-prepared-EQglTH/capture-LEOkBd'),('control','input-capture-page-prepared-bstQR8/capture-ikNkm2'),('final-candidate','input-capture-page-prepared-UJR4Jg/capture-8yDgtZ')]:
 folder=base/folder;raw=read(bind(folder/'result.json'));assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None);assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 parts={}
 for filename in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(folder/(filename+'.json')));verify(a['hashes']);parts[filename]={k:v for k,v in a.items() if k!='hashes'}
 latency=parts['input-latency-analysis'];assert latency['upperBoundMs']['samples']==120 and len(latency['negativeControls'])==5
 assert len(parts['input-tail-stage-analysis']['negativeControls'])==3 and len(parts['input-gpu-timing-analysis']['negativeControls'])==10
 gpu=parts['input-gpu-timing-analysis']['animation'];assert gpu['queries']['created']==gpu['queries']['deleted'] and gpu['queries']['live']==0
 if name=='control':assert latency['causal']['work']['installed']==latency['causal']['work']['uninstalled']==810 and latency['budget']=='FAIL'
 else:assert latency['causal']['work']['installed']==latency['causal']['work']['uninstalled']==0
 windows.append(dict(name=name,raw=str(folder/'result.json'),analyses=parts))
assert abs(windows[0]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-107.4327)<.001
assert abs(windows[1]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-103.6824)<.001
assert abs(windows[2]['analyses']['input-latency-analysis']['upperBoundMs']['p95']-99.1169)<.001
assert windows[2]['analyses']['input-latency-analysis']['budget']=='PASS'
a=windows[0]['analyses']['input-gpu-timing-analysis']['animation'];assert a['measured']==159 and not a['pending'] and not a['measuredWithoutCompletedFence']
a=windows[1]['analyses']['input-gpu-timing-analysis']['animation'];assert a['measured']==168 and not a['pending'] and a['measuredWithoutCompletedFence']==[168]
a=windows[2]['analyses']['input-gpu-timing-analysis']['animation'];assert a['measured']==159 and len(a['pending'])==1 and a['pending'][0]['ordinal']==160 and a['pending'][0]['fenceId']==756 and not a['measuredWithoutCompletedFence']
u=gates[1]['cases'][0]['details'];assert u['frameNotifications']==163 and u['stableContentVersions']==1 and u['fullStatesEqual']==121 and len(u['checks'])==21 and u['portsClosed'] and all(v==0 for v in u['transportResidency'].values())
assert (root/'scripts/engine-product/check-viewport-content-unit.mjs').read_text(encoding='utf8').count('assert.equal(frameNotifications,120);')==1
w=gates[2]['cases'][0]['details'];assert w['privateAdmission'] and w['sameTickPixelChange'] and w['sceneRegionsEqual'] and w['contentInstalls']==[10,11,11,11] and w['ownedAfterClose']==0
for p in base.glob('viewport-content*.log'):
 if not p.name.endswith('-record.log'):bind(p)
control=bind(base/'viewport-content-control-AfrPPS/result.json');c=read(control);assert sha(bind(c['candidate']))==c['candidateSha256'];assert sha(root/'studio/electron/renderer/EngineViewport.tsx')==c['candidateSha256']
for p in control.parent.iterdir():
 if p.is_file():bind(p)
for name in ['check-viewport-content-unit.mjs','check-viewport-content-window.mjs','capture-viewport-content-control.mjs','record-viewport-content-evidence.py']:bind(root/'scripts/engine-product'/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='viewport-content-progress-',dir=base));production=[]
for name in ['EngineViewport.tsx','viewport-content-source.ts']:
 p=bind(root/'studio/electron/renderer'/name);target=out/name;shutil.copyfile(p,target);bind(target);production.append(dict(path=str(p),snapshot=str(target),sha256=sha(p)))
report=dict(identity='n08-viewport-content-progress/1',status='ADOPTED_CONTENT_DEPENDENCY_VERSION_INPUT_NOT_STABLY_QUALIFIED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),contract=str(contract),previous=str(previous),production=production,gates=gates,retainedFailures=failures,ordinaryWindows=windows,archivedSourceSubstitutions=substitutions,
 findings=[
  'Approved private 3D content selection reuses existing OBJ/model/animation/image target and viewport classifications; stable resource dependencies retain the React content snapshot. Frame publication, draw/preparation and picking still use latest committed frames. Same-Tick changed payload also schedules presentation. Generic/accessor and Canvas fallback retain content invalidations. Errors during selection are not cached as old successful content.',
  'Actual 600warmup+120Worker Tick ordinary controller-layout MessageChannel admission:121 full states equal,120 frame notifications,one selected content version;21 resource/catalog/lifetime/fallback/failed-selection controls pass. Original3 frame-source assertions preserved. All transport residency becomes0.',
  'Actual private admission in Electron:before/candidate Game and Scene,4 snapshots each including same-Tick transform/tint update;all8 corresponding PNGs and all Scene regions equal. Same-Tick picture actually differs from preceding frame. Cold animation binding update reinstalls once;subsequent content install counts10,11,11,11. Idle5200ms,resize,device recovery,original async pending-picture/input/fence assertions and final zero owned resources pass.',
  'Original fixture initially encoded after rawJSON,losing static reference reuse;fixed by host encoding before browser receipt and actual MessageChannel admission. Cold0->121 animationTargets differ, so invalidation is required;121->135 and same-Tick changes reuse. Initial unit assertion targeted an overwritten deduplicated resource and an already-enabled2D classification;corrected to selected last resource and actual flag transition. All original failure reports and exact sources retained.',
  'Ordinary120input windows:firstcandidate107.4327msFAIL,control103.6824msFAIL,finalcandidate99.1169msPASS(single window). Control810 installations/uninstallations versus0 in both candidates; median70.283/75.851/71.336ms respectively. This establishes recurring subscription-work removal,not stable end-to-end or fullframe qualification. Every window retains original pixel/input/ledger/audio/13process retirement checks.',
  'GPU trace boundaries explicit:firstcandidate159 fully measured/paired/deleted;control168 measured/deleted with finalquery168 lacking completed hostfence;finalcandidate160 created/deleted with159 measured and terminalquery160/fence756 PENDING. No live queries. No composition,quality,READusage,precheck count orbudget relaxation.',
  'Report generation initially treated all163 test publications (120 warm frames plus43 invalidation/recovery probes) as120. Corrected the report assertion;original unit already checks120 before those probes. Writer failure retained.',
  'User reported no flicker; retained current normal composition. Typecheck and targeted oxlint passed through tool execution; no fabricated artifact receipt. Module dependency4case gate passes,with its exact earlier source recorded where applicable.'
 ],next='Continue stable ordinary input budget and fullframe qualification from final candidate baseline. Use existing same-clock stages to isolate publication-to-draw waiting and pending older-frame presentation; do not infer OS/GPU causality, repeat rejected optimizations without new evidence, weaken validation or reintroduce direct lowlatency composition. A single99.1169ms window does not establish stable100ms or16.7ms fullframe acceptance.',limitations=['N08-02 IMPLEMENTING and all3acceptanceNOT_RUN;no phase completion.','N06actual listening remains deferred;N08-01 administrator terminal not yet available;existing external device deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']);assert not any('viewport-content-progress-' in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('采用普通视口内容依赖版本：私有已准入3D帧复用现有资源目标/图片/分类计算，依赖稳定时不重装React绘制订阅；draw/prepare/picking继续取最新frame，同Tick画面变化也刷新。600预热后120真实Worker Tick/MessageChannel的121完整状态一致、内容版本1、逐帧通知120；21资源/catalog/身份/泛型/2D/失败重试控制及原frame-source3例通过。真实Electron普通Game/Scene修改前后各4帧含同Tick变换/颜色更新，8张对应PNG及全部672拾取区域相同，空闲/缩放/设备/异步等待输入和零资源回收通过。冷启动动画绑定变化应重装一次，随后安装计数10/11/11/11；原失败及夹具修正留档。普通120输入候选107.4327msFAIL、对照103.6824msFAIL、最终99.1169ms单轮PASS；对照810次订阅安装/卸载变为候选两轮0次，但稳定100ms/完整帧16.7ms仍未验收。GPU终端边界保留：首候选159全配对，对照168末查询缺完成fence，最终160中159测量且query160/fence756待完成，均删除无存活。保留用户无闪烁反馈及原合成/READ/2预检查/负载预算。')
task['implementation']['remaining'][0]=report['next']+' N08-02三项验收保持NOT_RUN；N06试听、N08-01管理员终端及原设备暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),retainedFailures=len(failures))))
