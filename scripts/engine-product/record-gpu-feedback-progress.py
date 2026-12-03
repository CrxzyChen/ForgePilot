"""Record the platform mapping boundary, withdrawn isolation and actual lifetime checks."""
import datetime,hashlib,json,pathlib,shutil,tempfile,subprocess,os
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08'
read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with open(p,'rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
hashes={};archives={};substitutions=[]
def bind(p):
    p=pathlib.Path(p).resolve();hashes[str(p)]=sha(p);return p
for folder in ['gpu-summary-before-ydvqe3i_','gpu-poll-isolation-before-n16hn2p8','gpu-poll-isolation-withdrawn-bbf8prou']:
    for p in (base/folder).rglob('*'):
        if p.is_file():archives[sha(p)]=bind(p)
def verify(mapping):
    for p,h in mapping.items():
        if pathlib.Path(p).is_file()and sha(p)==h:bind(p)
        else:
            assert h in archives,(p,h)
            row=dict(source=p,sha256=h,snapshot=str(bind(archives[h])))
            if row not in substitutions:substitutions.append(row)
previous=bind(base/'gpu-summary-progress-c9upiczn/result.json');verify(read(previous)['hashes'])
contract=bind(root/'docs/development/contracts/N08-GPU-SUMMARY-POLL-ISOLATION.json')
nextcontract=bind(root/'docs/development/contracts/N08-GPU-MORPH-CERTIFICATE.json')
restoration=read(bind(base/'gpu-poll-isolation-withdrawn-bbf8prou/restoration.json'))
for row in restoration['sources']:
    assert sha(bind(row['candidate']))==row['candidateSha256']
    if row.get('removedOwnNewFile'):assert not pathlib.Path(row['path']).exists()
    else:assert sha(bind(row['path']))==sha(bind(row['restoredFrom']))==row['restoredSha256']
spec=read(root/'docs/development/contracts/N08-GPU-OUTPUT-SUMMARY-FEASIBILITY.json')
for row in spec['sources']:assert sha(bind(row['path']))==row['sha256']
entries=[
 ('minimal-no-engine','feedback-device-baseline/run-kXvvtR',3,6),
 ('read-versus-fence','feedback-read-isolation/run-EtFnaa',0,3),
 ('read-shadow-allocation','feedback-shadow-controls/run-iIut8G',1,4),
 ('poll-binding-first','feedback-binding-controls/run-nOGfet',3,4),
 ('poll-binding-expanded','feedback-poll-bindings/run-H3h24r',1,4),
 ('raster-poll-only','gpu-output-raster-summary/run-dIAw1x',0,1),
 ('tf-poll-framebuffer-failure','gpu-output-summary/run-vLXCd9',0,1),
 ('raster-submit-and-poll','gpu-output-raster-summary/run-Lp95oA',0,1),
 ('raster-oracle-and-poll','gpu-output-raster-summary/run-HMTjKc',0,1),
 ('settled-foreign-state','gpu-output-raster-settled-state/run-fFXIvs',1,1),
 ('pending-lifetime','gpu-raster-lifetime/run-ZS7PiQ',1,1),
]
gates=[]
for label,folder,passing,total in entries:
    p=bind(root/'artifacts/engine-functional/N08'/folder/'result.json');g=read(p)
    assert len(g['cases'])==total and sum(c['status']=='PASS'for c in g['cases'])==passing
    assert g['status']==('PASS'if passing==total else'FAIL')and len(g['failures'])==total-passing
    assert not g['skips']and not g['changedInputs'];verify(g['hashes']);verify(g['artifactHashes'])
    gates.append(dict(label=label,path=str(p),status=g['status'],scope=g['scope'],cases=g['cases'],failures=g['failures']))
settled=gates[-2]['cases'][0]['details'];lifetime=gates[-1]['cases'][0]['details']
assert settled['comparisons']==109 and settled['rejections']==86 and settled['foreignStateRestored']and settled['pairs']==30
assert settled['allocated']==settled['deleted']==216 and settled['ownedAfterClose']==0
assert lifetime['allocated']==lifetime['deleted']==128 and lifetime['ownedAfterClose']==0 and len(lifetime['faults'])==12
for key in ['pendingClose','nullFenceRecovery','pendingDeviceLoss','actualOutputAfterRestore']:assert lifetime[key]
upstream=read(bind(base/'chromium-readback-source-kt4_dfkr/sources.json'))
for row in upstream['sources']:assert sha(bind(row['path']))==row['sha256']
decoder=pathlib.Path(upstream['sources'][2]['path']).read_text(encoding='utf8')
function=decoder.split('void GLES2DecoderPassthroughImpl::ReadBackBuffersIntoShadowCopies(')[1].split('error::Error GLES2DecoderPassthroughImpl::ProcessReadPixels')[0]
assert 'glMapBufferRangeFn(GL_ARRAY_BUFFER' in function and 'MarkContextLost(error::kOutOfMemory)'in function and 'TRANSFORM_FEEDBACK'not in function
for prefix in ['feedback-','gpu-raster-poll','gpu-raster-submit','gpu-raster-oracle','gpu-tf-poll','gpu-raster-settled','gpu-raster-lifetime','gpu-feedback-']:
    for p in base.glob(prefix+'*.log'):bind(p)
bind(__file__);out=pathlib.Path(tempfile.mkdtemp(prefix='gpu-feedback-progress-',dir=base))
env=dict(os.environ);env['ELECTRON_RUN_AS_NODE']='1'
versions=json.loads(subprocess.run([str(root/'node_modules/electron/dist/electron.exe'),'-p','JSON.stringify(process.versions)'],env=env,capture_output=True,text=True,check=True).stdout)
assert versions['electron']=='44.1.1'and versions['chrome']=='152.0.7977.65'
report=dict(identity='n08-gpu-feedback-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),status='PLATFORM_READ_SHADOW_FAILURE_IDENTIFIED_SETTLED_STATE_AND_LIFETIME_PASS_PROTOTYPE_NOT_ADOPTED',previous=str(previous),contract=str(contract),nextContract=str(nextcontract),versions=versions,upstream=upstream,restoration=restoration,gates=gates,archivedSourceSubstitutions=substitutions,
 findings=[
  'No-engine WebGL repro on ANGLE RTX3060Laptop/D3D11 reproduces exit34. Logs show GL_INVALID_OPERATION glMapBufferRange: Buffer is bound for transform feedback. Fence-only repro without the final diagnostic getBufferSubData still fails; changing active linked program or initializing TF does not fix it. This is not caused by GPU summary shader numeric logic.',
  'Installed Chromium152.0.7977.65 source shows READ usage buffers scheduled for shadow-copy updates, then ReadBackBuffersIntoShadowCopies binds each to ARRAY_BUFFER and maps it without isolating transform-feedback bindings. Null map marks context lost. Runtime diagnostics and same-version source together identify the pending READ shadow/TF-binding conflict; this is a browser-internal failure boundary, not evidence that an NVIDIA driver change is needed.',
  'Keeping the object unbound or detaching its index avoids the minimal failure but changes the externally observable state. DRAW-hint external dummy passes while READ/cpu-filled/pre-read fails. Completing a first fence before attaching the foreign READ buffer also passes. No production READ hint was changed.',
  'Temporarily unbinding only during polls appeared to pass one narrow control, but later null/empty-object cases and all full raster-state variants still fail. Deferred browser mapping can occur after state restoration, so this is not a reliable fix. Entire prototype poll/oracle/submit-isolation trial archived and restored byte-for-byte; new helper removed. TF variant also hits1286 with the deliberately incomplete foreign framebuffer; retained as actual failure.',
  'Additional settled-foreign-state experiment completes only the128B external fixture initialization fence BEFORE installing the same foreign bindings. Every original full-state, source-byte, numeric and lifecycle assertion remains. It passes109 comparisons/86 corruptions, all original foreign raster/TF bindings, actual128 outputs and216owned allocations/deletions. This adds a valid supported-state result; it neither fixes nor waives the original pending-shadow baseline.',
  'Separate actual raster lifetime check injects all10 allocation points and shader/link failures (12cases), with zero retained objects and original GL state preserved. Null fence cancels and can resubmit; close with pending candidate, immediate device loss, disposal and actual recomputed output after restoration all pass.128allocations/deletions,zeroowned. Ordinary pool accounting and lifecycle integration still require validation.',
  'Critical ordinary-path inspection: beginAsyncWithStorage rejects requests without morph. Therefore current non-morph summary must not be integrated as an input optimization for the ordinary controller load. It would preserve the expensive morph readback and fail to address the objective.',
  'Frozen next isolated contract uses conservative exact Q16 integer certificates for morph squared norms and orthogonality. Accepted certificate has provable error upper bound0.0006713874181514257 below unchanged1e-3; all16 finite lanes and exact normal/tangent sentinels required. Any uncertain/invalid block triggers whole original CPU readback/validation, preserving error order and partial bounds. This is a specification with rational proof, not implemented or measured coverage.',
  'Settled-state30pairs totalP50/P95 full201.45/213.5ms versus summary20.2/24.6ms remains isolated non-morph cost only. No new ordinary input test or input improvement claim. Production four frozen sources/no-flicker settings unchanged; typecheck/lint pass;20/27DONE and N08-02 all3NOT_RUN unchanged.'
 ],next='Implement and differentially validate the frozen Q16 conservative morph certificate on actual existing morph+instanced128-output buffers before any production integration. Preserve original complete CPU fallback for every uncertain block and original failure assertions. Establish actual certificate coverage and costs, then bounded pool ownership/accounting and ordinary input qualification. Retain pending external READ-shadow conflict as a platform failure; do not retry transient GL binding timing workarounds or treat non-morph cost as ordinary coverage.',limitations=['Original pending foreign READ-shadow/TF-binding platform failure remains.','No production GPU summary/morph certificate integration yet.','No new ordinary input/fullframe qualification; listening/admin/device deferrals unchanged.'],hashes=hashes)
result=out/'result.json';result.write_bytes((json.dumps(report,ensure_ascii=False,indent=2)+'\n').encode())
planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath);task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING'and all(a['status']=='NOT_RUN'for a in task['acceptance'])
shutil.copyfile(planpath,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('定位GPU摘要试验的外部状态故障：无引擎最小复现和当前Chromium152源码共同指向fence后的READ缓冲影子复制在TF绑定仍存在时映射失败并丢失上下文。短暂poll解绑在扩展控制中失败，整项试点逐字节撤回；原失败保留。外部缓冲先完成初始化fence后，同样全部状态断言通过：109数值对照/86非法输出/216资源归零。另完成10分配点与编译/链接共12故障、空fence恢复、pending关闭/设备丢失与恢复后实际输出，128资源归零。确认普通异步路径必须morph，禁止将非morph微基准直接作为输入优化；冻结Q16保守morph证书与全量CPU回退合同，尚未实现/集成。类型/lint通过，性能验收未变。')
task['implementation']['remaining'][0]=report['next']+' 保留用户确认的无闪烁设置与原暂缓边界。'
planpath.write_bytes((json.dumps(plan,ensure_ascii=False,indent=2)+'\n').encode());print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates))))
