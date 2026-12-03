"""Keep the actual instanced-overlap trial, rejection and exact restoration evidence."""
import copy,datetime,hashlib,json,pathlib,shutil,statistics,math,tempfile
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
def stats(a):
 a=sorted(a);return dict(samples=len(a),p50=statistics.median(a),p95=a[math.ceil(len(a)*.95)-1],maximum=a[-1]) if a else None
def fences(raw):
 t=raw['presentationInputTrace'];assert t['overflow']==0 and len(t['rows'])<=16384
 gpu={r['fenceId'] for r in t['gpu']['rows']};live={};created=set();completed=[];overlaps=[];maximum=0
 for row in t['rows']:
  kind,at,ident,value,extra=row
  if kind==1:
   assert ident not in created;created.add(ident)
   animation=ident in gpu
   assert not any(r['animation']==animation for r in live.values())
   if animation and live:
    prior=next(iter(live.values()));assert not prior['animation']
    overlaps.append(dict(animation=ident,priorMain=prior['id'],at=at,mainPreviouslyPending=prior['pendingPolls']>0))
   live[ident]=dict(id=ident,animation=animation,created=at,pendingPolls=0,ready=None,validating=False)
   maximum=max(maximum,len(live));assert maximum<=2
  elif kind in (2,3,4):
   assert ident in live,(kind,ident)
   r=live[ident]
   if kind==2:
    assert r['ready'] is None and value in [37146,37147,37148]
    if value==37147:r['pendingPolls']+=1
    else:r['ready']=at
   elif kind==3:
    assert r['ready'] is not None and not r['validating'];r['validating']=True
   else:
    assert r['validating'];r['completed']=at;completed.append(r);del live[ident]
 assert gpu<=created
 return dict(created=len(created),completed=len(completed),maxLive=maximum,overlaps=overlaps,
  trailing=list(live.values()),animationFenceMs=stats(r['ready']-r['created'] for r in completed if r['animation']),mainFenceMs=stats(r['ready']-r['created'] for r in completed if not r['animation']))
contract=bind(root/'docs/development/contracts/N08-INSTANCED-PREPARATION-OVERLAP.json');spec=read(contract)
candidate_path=bind(base/'instanced-overlap-candidate-4k7vrvtt/sources.json');candidate=read(candidate_path)
for row in spec['sources']+candidate:
 p=bind(row['snapshot']);assert sha(p)==row['sha256'];archives[row['sha256']]=p
old_check=bind(base/'check-instanced-overlap-before-capacity-assertion.mjs');archives[sha(old_check)]=old_check
gates=[]
for name,folder,status in [('ownership','instanced-preparation-overlap/run-DeCEB6','PASS'),('gpu-initial-count-assertion','instanced-preparation-overlap-gpu/run-i8Qcoe','FAIL'),('gpu-correct-capacity-count','instanced-preparation-overlap-gpu/run-vPPEgX','PASS'),('candidate-window','input-tail-trace/run-IRUsNr','PASS'),('restored-window','input-tail-trace/run-SWq5r2','PASS')]:
 p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
 assert g['status']==status and not g['skips'] and not g['changedInputs'] and bool(g['failures'])==(status=='FAIL')
 assert all(c['status']=='PASS' for c in g['cases']) if status=='PASS' else sum(c['status']=='FAIL' for c in g['cases'])==1
 verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),status=status,cases=g['cases']))
windows=[];negative=[]
for label,folder in [('candidate','input-capture-page-prepared-e5wdFa/capture-zh2LoP'),('restored','input-capture-page-prepared-7FiAAP/capture-3mhvnl')]:
 p=bind(base/folder/'result.json');raw=read(p);analyses=[]
 for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis']:
  a=read(bind(p.parent/(name+'.json')));verify(a['hashes']);analyses.append(a)
 latency,stages,gpu=analyses
 assert raw['status']=='PASS' and raw['retirement']==dict(checked=13,alive=[]) and raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
 assert latency['status']=='COLLECTION_VALIDATED' and latency['budget']=='FAIL' and len(latency['negativeControls'])==5
 assert stages['status']=='ALL120_STAGES_VALIDATED' and len(stages['negativeControls'])==3 and len(gpu['negativeControls'])==10
 a=gpu['animation'];assert a['queries']['created']==a['queries']['deleted']==a['measured'] and a['queries']['live']==0 and not a['pending']
 assert a['measuredWithoutCompletedFence']==([180] if label=='candidate' else [])
 f=fences(raw);assert f['maxLive']==(2 if label=='candidate' else 1) and len(f['overlaps'])==(129 if label=='candidate' else 0)
 assert all(r['mainPreviouslyPending'] for r in f['overlaps'])
 if label=='candidate':
  assert len(f['trailing'])==1 and f['trailing'][0]['id']==886 and f['trailing'][0]['animation']
  for name,mutate in [('missing-create',lambda r:r['presentationInputTrace']['rows'].remove(next(x for x in r['presentationInputTrace']['rows'] if x[0]==1))),('duplicate-create',lambda r:r['presentationInputTrace']['rows'].insert(0,next(x for x in r['presentationInputTrace']['rows'] if x[0]==1))),('foreign-gpu',lambda r:r['presentationInputTrace']['gpu']['rows'][0].__setitem__('fenceId',999999)),('invalid-poll',lambda r:next(x for x in r['presentationInputTrace']['rows'] if x[0]==2).__setitem__(3,0)),('overflow',lambda r:r['presentationInputTrace'].__setitem__('overflow',1))]:
   bad=copy.deepcopy(raw);mutate(bad)
   try:fences(bad)
   except AssertionError:negative.append(name)
   else:raise AssertionError(name)
 windows.append(dict(label=label,raw=str(p),upperBoundMs=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'],stages=stages['stages'],animation={k:v for k,v in a.items() if k!='pairs'},fences=f))
gpu_case=next(g for g in gates if g['name']=='gpu-correct-capacity-count')['cases'][0]['details']
assert gpu_case['actualPngEqual'] and gpu_case['devicePngEqual'] and gpu_case['pointerEqual'] and gpu_case['continuousPictureEqual'] and gpu_case['ownedAfterClose']==0
assert gpu_case['asyncProbe']['maxOwnedSyncs']==2 and gpu_case['asyncProbe']['overlapSubmissions']==2 and gpu_case['asyncProbe']['ownedSyncs']==0
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
assert not (root/'scripts/engine-product/check-instanced-preparation-overlap.mjs').exists()
observer=bind(base/'input-draw-aware-progress-11put3v_/result.json');observer_report=read(observer);verify(observer_report['hashes'])
for p in base.glob('instanced-overlap*.log'):bind(p)
for folder in base.glob('instanced-overlap-*-adapter-*'):
 for p in folder.iterdir():
  if p.is_file():bind(p)
bind(__file__)
out=pathlib.Path(tempfile.mkdtemp(prefix='instanced-overlap-progress-',dir=base))
report=dict(identity='n08-instanced-overlap-progress/1',status='POST_INSTANCING_OVERLAP_TRIAL_NOT_ADOPTED_PRODUCTION_RESTORED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),observerTrial=str(observer),contract=str(contract),candidate=candidate,productionRestoredExactly=spec['sources'],archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,actualGpuWindow=gpu_case,negativeControls=negative,
 findings=['Revisited prior rejected preparation overlap only after material production change: contiguous direct outputs and instanced batching. One old main fence plus one next animation candidate; prior main must signal before clear/shadow/main/publication. Original2prechecks,quality,normalcomposition,allnumeric/GLchecks andtimeouts unchanged.',
 '3ownership cases and actualGPU2cases pass. Realnear-camera fixture exercises2overlaps,max2fences,wholePNG/input/Scene/5200msidle/device recovery andzeroGPU/Syncretirement. Firstnewcountassertion falsely required32outputs perinstancedsubmission even afterarena-capacity splitting; preserved failure. Corrected toexact fixturesequence [[4,128],[16,384],[16,384]], equaloriginalstream. No pixel/numeric/tolerance assertion relaxed.',
 'Ordinarycandidate actually overlapped129animation preparations behindobservablypending mainfences,max2live.120inputP95126.489msFAIL,frame-to-drawP9549.1ms. Adjacentbyte-restoredcontrol105.2864msFAIL,frame-to-draw47.1ms. Nooverallbenefit; archiveandrestore oneproductionfileexactly,removeonlydependenttrialtestwrapper. Noadditionalpending-disposalqualification claimedafterperformance rejection.',
 'Candidate180GPUqueries measured/deleted; query180/fence886 remains pending inrenderer timeline atcutoff althoughqueryresultismeasured. That explicituncompletedboundary isnotdiscarded orreportedfullypaired. Restored172queries allmeasured/deleted/paired. Bothordinarywindows13processes retired.',
 'Typecheck passed. Initial lint used ESLint,which isnot thisrepositorylinttool,andfailedonmissingeslint.config; logpreserved. Usedinstalledprojectoxlintonthechangedrendererandpassed. No acceptance orqualificationadvanced.'
 ],next='Inspect Chromium GPU service/command-buffer and compositor scheduling with a bounded diagnostic trace on restored source. Reuse only relevant existing device/service trace collection mechanisms, not historical plan dependencies. Bind flush,fence and input/candidate markers where trace identity permits; distinguish GPU elapsed queries from service queue/CPU time and unknown boundaries. No furtherprecheck/cutover/Worker/overlap variant withoutnewcausal evidence. Originalcollector remainsdefault,100msbudget andnormalcomposition unchanged.',
 limitations=['N08-02 remains IMPLEMENTING/allthreeacceptanceNOT_RUN. Fullframe/input/defaultprofile andphysicalscanout qualification incomplete.','N06 listening deferred; privilegedWindowsheapterminal stillawaited. No install,package,publish oruserclientreplacement requested.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('instanced-overlap-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'] += [observer.relative_to(root).as_posix(),result.relative_to(root).as_posix()]
task['implementation']['completed'].append('完成截图时机与实例合批后准备重叠两项对照，均不采纳：等完整draw再抓真实合成像素，120输入P95 138.8363ms，对照120.6484ms均FAIL；4观察器生命周期、6负控通过，原采集器保持默认。基于128输出→4提交的新成本重试GPU准备重叠，3所有权/真实GPU整帧PNG/输入/Scene/闲置/设备/回收通过；原128输出在后续arena分块后的提交计数断言失败及精确修正留档。普通轨迹实际129重叠、最多2栅栏，但输入126.489ms，对照恢复105.2864ms均FAIL；帧到draw P95 49.1/47.1ms，无收益，生产逐字恢复。候选180查询全测量/回收，末尾query180/fence886未完成配对显式保留；对照172全配对。5轨迹负控、类型与oxlint通过，误用ESLint配置失败保留，未推进验收。')
task['implementation']['remaining'][0]='继续解决普通输入超100ms：当前恢复路径105.2864msFAIL，历史120.6484/135.0997/107.06等波动保留。无额外排队Tick；截图时机调整和实例合批后GPU准备重叠未获收益，已保留原采集器并恢复生产。下一步以有界Chromium GPU服务/命令缓冲与合成轨迹定位flush到栅栏首次完成观察之间的等待，严格区分GPU执行查询、服务端CPU/队列、RAF及未知边界，按实际标识关联，不跨时钟或相加分位数。无新因果证据不再调预检查/候选替换/Worker/准备重叠。保持2次预检查、完整旧画面、全部校验、原预算和正常无闪烁合成；N06/N08-01暂缓不变。'
plan_path.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),hashes=len(hashes),gates=len(gates),productionRestored=len(spec['sources']))))
