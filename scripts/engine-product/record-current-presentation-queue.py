"""Bind current-source queue observations without promoting diagnostic timing."""
import datetime,hashlib,json,math,pathlib,shutil,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={}
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
def verify(rows):
    for name,h in rows.items():assert sha(bind(name))==h,name
def stats(values):
    v=sorted(values);return dict(samples=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],maximum=v[-1])if v else None
previous=bind(base/'certificate-copy-progress-ky8cntbo/result.json');verify(read(previous)['hashes'])
gatepath=bind(root/'artifacts/engine-functional/N08/current-presentation-queue/run-ircBeq/result.json');gate=read(gatepath)
assert gate['status']=='PASS'and len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
assert not gate['failures']and not gate['skips']and not gate['changedInputs'];verify(gate['hashes']);verify(gate['artifactHashes'])
rawpath=bind(gate['cases'][0]['details']['raw']);raw=read(rawpath)
analysispath=bind(rawpath.parent/'current-presentation-queue-analysis.json');analysis=read(analysispath);verify(analysis['hashes'])
validationpath=bind(rawpath.parent/'current-queue-input-validation.json');validation=read(validationpath);verify(validation['hashes'])
assert validation['budget']=='FAIL'and round(validation['upperBoundMs']['p95'],4)==130.067
assert len(analysis['cohort'])==120 and len(analysis['negativeControls'])==6 and len(analysis['queueNegativeControls'])==8 and len(validation['negativeControls'])==5
assert raw['retirement']==dict(checked=13,alive=[])and raw['exit']==dict(code=0,signal=None)
assert raw['webglContext']['desynchronized']is False and raw['webglContext']['preserveDrawingBuffer']is True
events=raw['presentationInputTrace']['rows'];assert len(events)==19967 and raw['presentationInputTrace']['overflow']==0
q=analysis['queue'];assert q['created']==2759 and len(q['trailingPending'])==2
assert q['groups']['raf']['entered']==986 and q['groups']['raf']['canceled']==0
assert q['groups']['task']['entered']==1582 and q['groups']['task']['canceled']==189
assert len(q['preparedPublications'])==581 and analysis['summary']['inputsWithOldPublications']==60
starts=[e for e in events if e[0]==5];ends=[e for e in events if e[0]==6];assert len(starts)==len(ends)==987
assert all(a[1]<=b[1]and(i==len(starts)-1 or b[1]<=starts[i+1][1])for i,(a,b)in enumerate(zip(starts,ends)))
draw=dict(callbackMs=stats([b[1]-a[1]for a,b in zip(starts,ends)]),startCadenceMs=stats([b[1]-a[1]for a,b in zip(starts,starts[1:])]))
conditional={str(old):{key:stats([x[key]for x in analysis['cohort']if(x['oldPublications']>0)==old])for key in['commitToPublicationMs','upperBoundMs']}for old in[False,True]}
contract=bind(root/'docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json')
for row in read(contract)['sources']:assert sha(bind(root/row['path']))==row['sha256']
rejected=[str(bind(base/p))for p in ['instanced-overlap-progress-q11wr9a9/result.json','input-candidate-rejected-yfj3wqwr/result.json','ready-input-rejected-ffj100i8/result.json']]
for name in ['prepare-current-presentation-queue.mjs','capture-current-presentation-queue.mjs','analyze-current-presentation-queue.py','validate-current-queue-input.py']:bind(root/'scripts/engine-product'/name)
for p in base.glob('current-presentation-queue-*.log'):bind(p)
assert 'len(trace[\'rows\'])<=16384'in(base/'current-presentation-queue-general-analysis.log').read_text()
bind(__file__)
report=dict(identity='n08-current-presentation-queue-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='CURRENT_SOURCE_QUEUE_ATTRIBUTED_DIAGNOSTIC_INPUT_BUDGET_FAIL_NO_PRODUCTION_CHANGE',previous=str(previous),contract=str(contract),gate=str(gatepath),raw=str(rawpath),analysis=str(analysispath),inputValidation=str(validationpath),resolvedRejectedAlternatives=rejected,draw=draw,conditionalInputGroups=conditional,queue=q,summary=analysis['summary'],negativeControls=analysis['negativeControls']+analysis['queueNegativeControls']+validation['negativeControls'],findings=[
 'Current certificate/COPY source:19967/32768 bounded events,zero overflow,120 original inputs,600+warmup,1610 contiguous native commits,actual composed PNG checks,audio closure and13owned-process retirement. Diagnostic input upper-boundP95130.067ms FAIL100ms; collection PASS is not budget PASS. Prior ordinary unprofiled97.9275ms sample remains valid only for its measured scope; this run does not establish diagnostic overhead as the cause of the difference.',
 '2759queued handles:986RAF entered,1582tasks entered,189tasks canceled,twohandles still pending at trace cutoff. One extra draw belongs to a RAF queued before tracing and is not assigned a fabricated request timestamp. RAF queue waitP9517.3ms; requested0ms task waitP952.9ms,requested4ms waitP956.2ms. Existing2prechecks and allfence/presentation behavior unchanged.',
 '581prepared draw-ready publications waitP9512ms before whole GL publication.97/120 input-associated warm starts are attributed;23are explicitly unmatched.60/120inputs publish one old frame after the input commit. These conditional groups describe association,not proof that candidate cancellation would improve latency. Earlier pending and ready-only replacement trials failed and remain rejected.',
 'Observed main fence completionP9519.5ms and controller output21.8ms include scheduling and command service,not GPU duration.987draw callbacks haveCPU P959.7ms and startcadenceP9521.7ms in this diagnostic input/capture workload. Prior sustained profile had43.9ms cadence; different workloads and observers must not be equated or substituted for full-frame qualification.',
 'Original general analyzer rejected19967rows against its16384bound; failure log preserved. A separate version-gated validator uses this contract\'s pre-frozen32768bound and preserves original120pixels/order/ledger/audio/retirement,100msbudget andfive corruption controls. Full cohort analyzer passes6original plus8queue corruption controls. Original analyzer and production sources unchanged.',
 'No evidence supports generic timer retuning or replay of rejected overlap/candidate-replacement variants. User-confirmed no-flicker settings,CPU fallback,budgets,quality and existing lifecycle behavior remain. N08-02 stays IMPLEMENTING;allthreeacceptance NOT_RUN.'
 ],next='Retain current conditional certificate/COPY and no-flicker settings. N08-02 remains unqualified: inspect current-source GPU/service submission and ordinary sustained presentation completion using existing bounded observers; compare scope explicitly with input/capture diagnostics. Queue observation does not justify changing2prechecks, overlapping prior main work, or replacing pending/ready input candidates: all already have rejected ordinary comparisons. Seek a distinct current-source cost/invalidation mechanism before production edits; do not repeat certificate microbenchmarks or accept CPU callback timing as full-frame performance.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='current-presentation-queue-progress-',dir=base));result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('在当前证书/COPY生产源上完成120输入队列归因，无生产改动：19967/32768事件无溢出，986RAF、1582任务执行、189任务取消，末尾2句柄未完成明确保留；RAF排队P95 17.3ms，0/4ms准备任务实际2.9/6.2ms，581次draw-ready到发布P95 12ms。60输入先发布旧候选，仅作为关联；旧准备重叠、pending/ready候选替换失败对照继续拒绝。诊断输入130.067ms仍FAIL，原未开诊断97.9275ms样本不扩展为整体资格。原分析器16384行上限拒绝留档，新版本单独按预冻结32768校验；6因果+8队列+5输入负控通过，13进程正常退出。CPU回调9.7ms/启动间隔21.7ms仅本诊断负载，不替代持续窗口43.9ms或完整帧目标。')
task['implementation']['remaining'][0]=report['next'];planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode())
print(json.dumps(dict(result=str(result),hashes=len(hashes),productionUnchanged=True)))
