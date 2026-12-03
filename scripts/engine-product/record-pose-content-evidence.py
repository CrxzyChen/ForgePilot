"""Record observed invalidation and exact field changes, without claiming a UI fix."""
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
            r=dict(source=p,sha256=h,snapshot=str(archives[h]))
            if r not in substitutions:substitutions.append(r)
contract=bind(root/'docs/development/contracts/N08-POSE-CONTENT-VERSION.json');spec=read(contract)
fields_contract=bind(root/'docs/development/contracts/N08-POSE-CONTENT-FIELDS.json');assert read(fields_contract)['parentSha256']==sha(contract)
for row in spec['sources']:
    assert sha(bind(row['path']))==sha(bind(row['snapshot']))==row['sha256']
for name in ['field-check-before-host-receipt-fix.mjs','field-check-json-value-census.mjs']:
    p=bind(base/'pose-content-before-mk2lj6lu'/name);archives[sha(p)]=p
previous=bind(base/'private-patch-progress-kynd12_s/result.json');verify(read(previous)['hashes'])
gates=[]
for name,folder in [('ordinary-baseline','input-tail-trace/run-o4q6ss'),('initial-json-census','pose-content-fields/run-wBz3C3'),('strict-census','pose-content-fields/run-ZkqxyQ')]:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert g['status']=='PASS' and not g['skips'] and not g['changedInputs'] and not g['failures'] and len(g['cases'])==1 and g['cases'][0]['status']=='PASS'
    verify(g['hashes']);verify(g['artifactHashes']);gates.append(dict(name=name,path=str(p),scope=g['scope'],cases=g['cases']))
failed=read(bind(root/'artifacts/engine-functional/N08/pose-content-fields/run-sYkk3g/result.json'))
assert failed['status']=='FAIL' and len(failed['failures'])==1 and 'undefined' in failed['failures'][0]['error'] and 'null' in failed['failures'][0]['error'];verify(failed['hashes']);verify(failed['artifactHashes'])
folder=base/'input-capture-page-prepared-3c49Ge/capture-XPZXg0';raw=read(bind(folder/'result.json'));parts={}
assert raw['retirement']==dict(checked=13,alive=[]) and raw['exit']==dict(code=0,signal=None)
assert raw['webglContext']['desynchronized'] is False and raw['webglContext']['preserveDrawingBuffer'] is True
for name in ['input-latency-analysis','input-tail-stage-analysis','input-gpu-timing-analysis','pose-content-analysis']:
    a=read(bind(folder/(name+'.json')));verify(a['hashes']);parts[name]={k:v for k,v in a.items() if k!='hashes'}
latency=parts['input-latency-analysis'];assert latency['budget']=='FAIL' and abs(latency['upperBoundMs']['p95']-143.2557)<.001 and len(latency['negativeControls'])==5
assert len(parts['input-tail-stage-analysis']['negativeControls'])==3 and len(parts['input-gpu-timing-analysis']['negativeControls'])==10
animation=parts['input-gpu-timing-analysis']['animation'];assert animation['queries']['created']==animation['queries']['deleted']==animation['measured']==149 and animation['queries']['live']==0 and not animation['pending'] and not animation['measuredWithoutCompletedFence']
content=parts['pose-content-analysis'];assert content['rows']==content['frameEvents']==990 and len(content['negativeControls'])==8 and content['trueCounts']['unchanged']==0 and content['potentialControllerOnly']==3
assert content['differenceGroups']==[dict(fields=['drawables'],rows=987),dict(fields=[],rows=3)]
census=gates[-1]['cases'][0]['details'];assert census['rows']==120 and census['fullStatesEqual']==121 and census['changedEntries']==census['valueChangedEntries']==14736 and census['portsClosed'] and all(v==0 for v in census['transportResidency'].values())
assert census['fields']==gates[1]['cases'][0]['details']['fields']
assert set(census['fields'])=={'transform3d','worldMatrix','tint','asset','materialBinding','animation'}
for name,row in census['fields'].items():
    assert row['referenceChanges']==14736 and row['valueChanges']==(14736 if name in ['transform3d','worldMatrix'] else 0) and row['added']==row['removed']==0
assert census['comparison'].startswith('node:isDeepStrictEqual')
for p in base.glob('pose-content*.log'):
    if not p.name.endswith('-record.log'):bind(p)
for folder in base.glob('pose-content-build-adapter-*'):
    for p in folder.iterdir():
        if p.is_file():bind(p)
for name in ['prepare-pose-content-timeline.mjs','analyze-pose-content-timeline.py','check-pose-content-fields.mjs','record-pose-content-evidence.py']:bind(root/'scripts/engine-product'/name)
for name in ['studio/electron/renderer/viewport-resource-targets.ts','studio/electron/renderer/viewport-frame-source.ts','studio/electron/renderer/EngineViewport.tsx','studio/resource-validation/native-controller-render.ts']:bind(root/name)
out=pathlib.Path(tempfile.mkdtemp(prefix='pose-content-progress-',dir=base))
report=dict(identity='n08-pose-content-progress/1',status='ACTUAL_CONTENT_INVALIDATION_AND_TRANSFORM_FIELD_CENSUS_VALIDATED_PRODUCTION_UNCHANGED',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contracts=[str(contract),str(fields_contract)],production=spec['sources'],gates=gates,initialHostReceiptFailure=failed,ordinaryWindow=parts,fieldCensus=census,archivedSourceSubstitutions=substitutions,
    findings=[
        'Baseline ordinary Workbench records990content publications, each paired to its original frameevent with no table/scalar overflow;8corruption controls pass. All990private payloads/controller packets are admitted. Cameras/lights/resources/scene/catalog/envelope identities unchanged, but987drawable arrays changed. Entirepayload identity is not a safe proxy for resource dependency stability; simply ignoring controller observation changes would cover only3rows.',
        'All990publications invalidated content, with990scheduler installations/uninstallations and zeroowner creations/cancelRAF during capture. These are observed counts, not an exclusive React CPU attribution or proof that skipping them is safe. Draw and preparation already read getFrame(), while existing content guards protect committed resource closures.',
        'Separate actual existing neutral mixed project:600warmup then120Worker ticks using ordinaryControllerLayoutEncoder/Decoder and a realNodeMessageChannel. Full runtime/render/controller values match121snapshots, ports close and all transport residency counters become0. Among14,736changed immutable drawables, only transform3d/worldMatrix values changed; tint/asset/materialBinding/animation objects changed identity but retained complete values.',
        'Firstfieldcheck incorrectly read failure on the outer advanceForHost receipt and failed before measurement; exact source and failure preserved. Corrected test checks summary.failure and committedTicks. InitialJSONcensus is retained but the final strictcensus uses isDeepStrictEqual with signedzero,undefined-membership andsparse-hole controls; results agree. Headless field census is not browser performance or input qualification.',
        'Original120pixel/input/ledger/audio/13processretirement passes. Diagnostic inputP95143.2557msFAIL remains;149animationqueries fully measured/paired/deleted. No production source,composition,quality,polling orbudget changed. No performance acceptance promoted.'],
    next='Implement a viewport content-dependency selector that reuses the existing derived model/animation/OBJ/image resource selection and viewport classifications instead of using entire drawable-array identity. Move/reuse existing selection work, do not add a new recurring fullworld comparison. Keep an immutable content snapshot only when these dependencies/envelope remain equal, while every frame still updates draw/prepare/picking through getFrame. Preserve generic/mutable and Canvas raster-cache semantics conservatively. Change content guards to the new selected dependency identity, test resource/material/visibility/camera/scene/owner transitions and actual admitted private-controller snapshots in Electron (raw fixture snapshots alone do not exercise private proof). Then ordinary candidate/control measurement decides adoption.',
    limitations=['N08-02 IMPLEMENTING/all3acceptanceNOT_RUN; ordinary100ms/fullframe16.7ms qualification still incomplete.','N06listening andN08-01adminheap deferrals and all preceding failures retained.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('pose-content-progress-' in e for e in task['evidence'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('完成真实内容失效定位，未改生产：普通Workbench990条内容记录全部与原frame事件配对，零溢出，8负控通过；摄像机/灯光/资源/场景/catalog/身份全稳定，但987次drawables数组变化、990次内容失效和effect安装/卸载。仅忽略controller变化只能覆盖3条，不能直接采用。600预热后120真实Worker Tick通过普通ControllerLayout及实际MessageChannel，121完整状态相同、端口/宿主回收；14,736个变化drawable只有transform3d/worldMatrix实际变值，tint/asset/materialBinding/animation只是同值新身份。首版误读advanceForHost外层failure失败保留，改查summary.failure/committedTicks；最终isDeepStrictEqual含-0/缺字段/稀疏洞控制，与早期JSON统计一致。原120像素/输入/账本/音频/13进程回收通过，149查询全测量配对删除，输入诊断143.2557ms仍FAIL。下一步复用现有资源选择结果形成React内容依赖版本，继续逐帧绘制/拾取，不新增全世界扫描或跳校验。')
task['implementation']['remaining'][0]='继续普通输入稳定100ms优化：上一轮990发布/987drawables变化证明不能仅忽略controller；真实600预热+120Tick的14,736变项只有transform3d/worldMatrix变值，其余资源绑定同值新对象。下一步实现viewport内容依赖选择层，移动/复用已有model/animation/OBJ/image资源选择与视口分类计算，避免新增每Tick全世界比较；内容依赖及身份相同时保留React版本，draw/prepare/picking仍取getFrame最新快照，内容守卫改用所选依赖身份。泛型/可变输入和Canvas栅格缓存保守保持；覆盖资源/材质/可见性/摄像机/场景/owner切换，真实Electron必须使用已准入私有controller数据，原始JSON夹具不足以覆盖。普通候选/对照决定采用，保持无闪烁合成/READ/2预检查/负载质量全部预算；N08-02验收仍NOT_RUN，N06/N08-01暂缓不变。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
