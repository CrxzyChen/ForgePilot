"""Keep the faster isolated certificate trial's failed ordinary budget and exact restoration."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd()
base=root/'artifacts/engine-product/N08'
hashes,aliases={},[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
hash_cache={}
def sha(p):
    p=pathlib.Path(p).resolve();stat=p.stat();signature=(stat.st_size,stat.st_mtime_ns)
    cached=hash_cache.get(p)
    if cached and cached[0]==signature:return cached[1]
    with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    after=p.stat();assert signature==(after.st_size,after.st_mtime_ns),str(p)
    hash_cache[p]=(signature,value);return value
restoration_path=base/'certificate-block64-rejected-i08dhwit/restoration.json'
restoration=read(restoration_path)
candidates={pathlib.Path(r['path']).resolve():r for r in restoration['sources']}
for p,r in candidates.items():
    assert sha(p)==r['restoredSha256'] and sha(r['before'])==r['restoredSha256']
    assert sha(r['candidate'])==r['candidateSha256']
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        r=candidates.get(p);assert r and expected==r['candidateSha256'],(str(p),expected,actual)
        snapshot=pathlib.Path(r['candidate']);assert sha(snapshot)==expected
        hashes[str(snapshot)]=expected
        row=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(snapshot))
        if row not in aliases:aliases.append(row)
    hashes[str(p)]=actual;return p
def bound(p):
    d=read(bind(p))
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for p,h in d.get(key,{}).items():bind(p,h)
    return d
def gate(name,run,count=1,status='PASS'):
    p=root/'artifacts/engine-functional/N08'/name/run/'result.json';d=bound(p)
    assert d['status']==status and len(d['cases'])==count and not d['skips'] and not d['changedInputs']
    if status=='PASS':assert not d['failures'] and all(c['status']=='PASS' for c in d['cases'])
    else:assert len(d['failures'])==1
    return dict(path=str(p),status=status,cases=d['cases'],failures=d['failures'])
prior_path=base/'frustum-product-progress-f5_b3f1o/result.json'
prior_receipt_path=base/'frustum-product-final-verification.json';prior_receipt=read(bind(prior_receipt_path))
assert prior_receipt['status']=='PASS_BOUND_EVIDENCE_AND_CURRENT_SOURCE'
prior=read(bind(prior_path,prior_receipt['hashes'][str(prior_path)]))
# Historical evidence remains linked by its already verified receipt; only new
# evidence and every current production source are revalidated in this run.
bound(base/'certificate-block64-verifier-reuse.json');bind(base/'certificate-block64-recorder-before-reuse.py')
tail=bound(base/'certificate-block64-tail-analysis.json')
assert len(tail['arms'])==2 and all(len(a['controls'])==3 and len(a['rows'])==120 for a in tail['arms'])
production=dict(prior['productionSources'])
for p,h in production.items():assert sha(p)==h
for p,r in candidates.items():production[str(p)]=r['restoredSha256']
bound(restoration_path)
for r in restoration['sources']:bind(r['before'],r['restoredSha256']);bind(r['candidate'],r['candidateSha256'])
contracts=[]
for name in ('N08-CERTIFICATE-BLOCK64.json','N08-CERTIFICATE-BLOCK64-INTEGRATION.json','N08-CERTIFICATE-BLOCK64-WINDOW.json'):
    p=root/'docs/development/contracts'/name;d=bound(p);contracts.append(str(p))
    for r in d.get('sources',[]):bind(r['snapshot'],r['sha256'])
    if 'source' in d:bind(d['source']['snapshot'],d['source']['sha256'])
parity=gate('certificate-block64-parity-cost','run-87Uc4v')
r=parity['cases'][0]['details']
assert r['comparisons']==360 and r['invalid']==293 and r['validFallbacks']==25
assert len(r['controls'])==6 and r['pairs']==30 and r['actualParts']==128 and r['actualVertices']==49152
assert r['allocated']==r['deleted']==901 and r['ownedAfterClose']==0 and r['foreignStateRestored']
for rows in r['samples'].values():assert len(rows)==30
local=bound(base/'certificate-block64-local-analysis.json');bind(local['raw'],local['rawSha256'])
assert local['decision']=='ELIGIBLE_FOR_ORDINARY_TRIAL' and local['reduction']>=.10
assert local['candidate']['totalMs']['p95']<=local['original']['totalMs']['p95']
failed=gate('certificate-block64-lifecycle','run-IXeAeQ',status='FAIL')
assert 'Exact pending CPU charge' in failed['failures'][0]['error']
for p in (base/'gpu-morph-production-hvgngl').iterdir():
    if p.is_file():bind(p)
bound(base/'certificate-block64-charge-derivation.json')
life=gate('certificate-block64-lifecycle-charged','run-1jgWd3')
l=life['cases'][0]['details'];assert len(l['cases'])==10 and len(l['faults'])==len(l['allocationPattern'])+2
assert l['allocated']==l['deleted']==322 and l['ownedAfterClose']==0
pool=gate('morph-ordinary-original-pool','run-Gs3bM2')
x=pool['cases'][0]['details'];assert len(x['cases'])==10 and len(x['rangeCases'])==5
assert x['actualFieldsCompared']==3145728 and x['multichunkFieldsCompared']==6291456 and x['rangeCases'][-1]['fields']==6287360
assert x['fullOutputValidation'] and x['blockingWaits']==x['ownedAfterClose']==0
picture=gate('render-worker-picture-window','run-zSNGlq',2)
x=picture['cases'][0]['details'];assert x['actualPngEqual'] and x['pointerEqual'] and x['devicePngEqual'] and x['ownedAfterClose']==0
assert x['asyncProbe']['fences']==x['asyncProbe']['deleted']==23 and x['asyncProbe']['readbacksBeforeReady']==x['asyncProbe']['blockingWaits']==0
ordinary=[]
for label,run,path in [('control','run-88C6uC','input-capture-page-prepared-kGXaw0/capture-PN8JnD'),('candidate','run-Mh5fRj','input-capture-page-prepared-FaIOBm/capture-eDL58X')]:
    g=gate('input-diagnostics-off',run);f=base/path;raw=bound(f/'result.json');a=bound(f/'input-latency-analysis.json');bound(f.parent/'prepared.json')
    assert len(a['negativeControls'])==5 and a['upperBoundMs']['samples']==120
    assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    ordinary.append(dict(label=label,gate=g['path'],raw=str(f/'result.json'),budget=a['budget'],upperBoundMs=a['upperBoundMs'],commandMs=a['commandMs'],observerMs=a['acceptedObserverMs'],controls=a['negativeControls'],retirement=raw['retirement']))
assert ordinary[0]['budget']=='PASS' and ordinary[1]['budget']=='FAIL' and ordinary[1]['upperBoundMs']['p95']>100
for folder in ('studio-engine-profile-prepared-S3sN2n','input-composed-marker-prepared-l7I3Q5'):
    bound(base/folder/'prepared.json')
for p in (root/'scripts/engine-product').glob('*certificate-block64*'):
    if p.is_file():bind(p)
for p in base.glob('certificate-block64-*.log'):
    if p.name!='certificate-block64-progress-record.log':bind(p)
for name in ('certificate-block64-types.log','certificate-block64-current-lint.log','certificate-block64-lint.log'):
    assert not (base/name).read_text(encoding='utf-8-sig').strip()
bind(__file__)
record=dict(identity='n08-certificate-block64-progress/1',status='LOCAL_GAIN_ORDINARY_TAIL_FAIL_EXACT_RESTORATION',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',previous=str(prior_path),productionChanged=False,productionSources=production,contracts=contracts,local=dict(gate=parity,analysis=local),initialLifecycleFailure=failed,lifecycle=life,originalPool=pool,picture=picture,ordinary=ordinary,restoration=restoration,
 findings=[
 'Distinctfromrejectedlayout-onlytrial:certificateblock256to64vertices increasesparallelismwithunchangedintegerproof,sourceownership,CPUfallback,andallvertexcoverage.4096blocks packed4descriptors/8outputpixels perrow,maxtextureheight1024. Added245760GPUbytes/147456CPUbytes explicitly charged; pooladmission divisorchangedto64 inproductiontrial.',
 '360reference/candidate/CPUcomparison cases(293invalid/25validfallback),6faultcontrols includingnew64vertexedge/tail,foreignstateandall901resourcesretired.30alternating128part49152vertexpairs:completedeformation-submit/fence/read median11.45to10.05ms(12.227percent),P9513.4to11.7;certificateGPUmedian4.02944to3.423232ms. Localclockmeasurementsdonotestablishordinaryinputgain.',
 'Initiallegacy lifecycleprobe failedexactpendingCPUcharge because its3assertions fixed49172bytes. Originalprobe andFAILretained; separateprobe changesonly3expectations to196628(4096*48+20),preservingall10cases. Actualallocationaccounting,optionalcacheeviction/CPUfallback,lateinvalid/silentIOrejection,lastlease/cancel/device-rebuild pass;322objectsretired.',
 'Integratedcandidateoriginalpool10cases/5rangecases compare3145728fields plus6291456multichunk and6287360boundaryfields; zeroblockingwaits/ownedresources. GameScenewindow2cases passoldrenderer-referencepixels,pointer,5200msidle/device-restoration and23fenceretirement. Bothwindowarmsusecandidatecertificate; originalcertificateandCPUparityisprovidedbyseparatenumericalcheck,notclaimedfromthewindowreference.',
 'Freshordinarycontrol120inputsP5076.4839ms P9598.7166msPASS;candidateP5066.19635/P95103.5115msFAIL100ms despite localgain. ControlP5076.4839ms; medianimprovementcannotreplaceP95budget. Sequentialrunsdonotproveacausalregression. Eachoriginal5negativecontrolsand13ownerretirements pass; collectionPASSisnotbudgetPASS.',
 'Stoppedafterfirstcandidatefailure underfrozencontract;secondinputandsustained4200windowNOT_RUN. Candidate2filesarchived andproductionbyte-exactrestoredonlyaftercaptureprocessterminated. Types/targetedlintpassedbeforetrial. No scheduler,normalcomposition,preserveDrawingBuffer/desynchronized orflicker-policychanges.',
 'N08A1/A2/A3remainNOT_RUN;listening/adminheap/devicedeferrals unchanged. No installation/publication.'
 ],next='Keep restored256vertexcertificate and validatedresource selector.64vertexparallelproof islocallyfaster butordinaryP95fails;donotretryunchanged. Tracefutureordinarytail againsthostinputack,rendererqueueandRAFpublicationdeadlinebeforeanothercritical-pathchange;fullprofile/DPI/GPU/compositor/inputqualificationremains. Candidate median improvementisnotP95acceptance.',sourceAliases=aliases,hashes=hashes)
record['reusedHistoricalVerification']=str(prior_receipt_path)
record['tailPartition']=tail
record['verificationMethod']='Current19baselineentries andnewsource/artifactbindings checked; historicaltree reused through priorrecordSHA receipt. Duplicate files withinthisquiescentverification use(size,mtime_ns)-checkedhashmemoization. No historicalqualification is promoted.'
out=pathlib.Path(tempfile.mkdtemp(prefix='certificate-block64-progress-',dir=base));p=out/'result.json';p.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('certificate-block64-progress-' in e for e in task['evidence']);shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(p.relative_to(root).as_posix())
task['implementation']['completed'].append('校验证书64顶点块并行试验已完成且撤回：整数校验/完整CPU回退不变，4096块二维打包及增加GPU245760/CPU147456字节全额核账。360数值对照（293非法/25有效回退）、6故障控制、901资源释放通过；30交替128部件49152顶点完整变形提交/栅栏/读取中位11.45→10.05ms快12.23%，P9513.4→11.7ms。原生命周期固定49172字节断言失败保留，独立探针仅3处改为明确196628字节后原10生命周期/322资源释放通过；生产试验原输出池10+5用例与3145728/6291456/6287360字段、GameScene2用例/23栅栏/空闲/设备恢复通过。普通120输入对照P9598.7166ms，候选P95103.5115ms超100预算，虽中位76.4839→66.19635ms仍拒绝；各5原负控/13退出保留，停止第二候选及持续窗，两个生产文件已在进程结束后逐字节恢复。类型/lint通过，正常合成/防闪烁和N08验收状态不变。')
task['implementation']['remaining'][0]=record['next']+' N06听音/N08-01管理员堆采样暂缓保留。';plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(p),bindings=len(hashes),aliases=len(aliases),decision=record['status'],productionChanged=False)))
