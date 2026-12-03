"""Record current hardware-bound phase evidence without claiming full qualification."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set()
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
 with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def bind(p,h=None):
 p=pathlib.Path(p).resolve();actual=hashes.get(str(p)) or sha(p);assert h is None or actual==h,(str(p),h,actual);hashes[str(p)]=actual;return p
def bound(p):
 p=bind(p);r=read(p)
 if p in seen:return r
 seen.add(p)
 for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
  for name,h in r.get(kind,{}).items():
   q=bind(name,h)
   if q.name=='prepared.json':bound(q)
 return r
contract=root/'docs/development/contracts/N08-CURRENT-MAIN-GPU-PHASES.json';bound(contract)
folder=base/'studio-engine-profile-prepared-717jHm/capture-BbvzKF';raw=read(bind(folder/'result.json'));a=bound(folder/'main-gpu-phases-analysis.json')
gp=root/'artifacts/engine-functional/N08/current-main-gpu-phases/run-GnKpC2/result.json';g=bound(gp);assert g['status']=='PASS' and len(g['cases'])==1 and g['cases'][0]['status']=='PASS' and not g['failures'] and not g['skips'] and not g['changedInputs']
bound(folder.parent/'prepared.json');assert len(a['negativeControls'])==8 and len(a['originalClockNegativeControls'])==12 and raw['retirement']==dict(checked=13,alive=[])
assert a['gpuRetirement']==dict(created=3612,deleted=3612,pending=0,active=False,disposed=True)
assert a['cpu']['rows']==128 and a['cpu']['ordinary']==125 and a['samplesAfterLastCallbackTick']==101
assert raw['measurement']['profile']['objects']==1198 and len(raw['draws']['frames'])==4200 and raw['draws']['failedDraws']==0
previous=base/'effects-current-cpu-progress-m7msyqtq/result.json';bind(previous)
for name in ('prepare-current-main-gpu-phases.mjs','capture-current-main-gpu-phases.mjs','analyze-current-main-gpu-phases.py'):bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
for p in base.glob('current-main-gpu-phase-*.log'):
 if p.name!='current-main-gpu-phase-record.log':bind(p)
record=dict(identity='n08-current-main-gpu-phases-progress/1',status='CURRENT_MAIN_GPU_CPU_PHASES_AND_ORIGINAL4200_WINDOW_MEASURED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract),gate=str(gp),raw=str(folder/'result.json'),analysis=str(folder/'main-gpu-phases-analysis.json'),hardware=a['hardware'],fullWindow=a['fullWindow'],successfulCallbackRate=a['successfulCallbackRate'],phaseWindow=a['phaseWindow'],mainGpu=a['mainGpu'],mainGpuWithSubmissions=a['mainGpuWithSubmissions'],cpu=a['cpu'],gpuRetirement=a['gpuRetirement'],samplesAfterLastCallbackTick=a['samplesAfterLastCallbackTick'],negativeControls=a['negativeControls'],originalClockNegativeControls=a['originalClockNegativeControls'],retirement=a['retirement'],limitations=a['limitations'],visual=dict(path=str(folder/'workbench.png'),inspection='Complete Studio shell and neutral scene visible, paused5895/combined5894. Static screenshot is not temporal flicker acceptance.'),findings=['Current mixed1198object full4200draw callback window,600warm3600measure,actualRTX3060LaptopANGLE/D3D11 bound. Native60.0039Hz,simulationP955.1368ms; drawcallbackP9511.8ms andstartcadenceP9537ms. Successful callback rate43.2126/s is not physicalFPS or fullframeGPU.','Main3D GPU3558nonzero-submission samplesP951.37728ms,mean0.784384ms. Including54zero-submission retained samples3612queries; all3612retired. Mainpass cost alone does not explain37mscallbackcadence. OtherGPU stages and browserpresent are not covered by thisquery.','CPU terminal125nonretained completedframesP9515.7ms,resources_cameraP959.4ms,animation_bindingP955.3ms,selected_output_acquireP954.4ms. Resources includes animation preparation; acquisition nests inside animation. Overlapping costs must not be added.','CPUmodel_matrixmean1.528ms andshadowcasterpreparemean1.6768ms include diagnostic timing overhead. Existing matrix reuse and GPU certificate validation remain; no microoptimization is adopted from these numbers alone.','Prior candidate replacement and cutover experiments already rejected; do not retry unchanged. No production code changed in this phase study.'],next=['Separate selected-output acquisition admission,driver submission,certificate readback and publication CPU using bounded diagnostic counters before selecting a new optimization.','Measure deformation/certificate/shadow/overlayGPU separately where needed; do not infer theircost frommainpass. Keep normalRAF-onlyfixedpresenter and all validation.','Continue fullN08-02profile/repetition/DPI/input/memory qualification; listening/adminheap deferrals unchanged.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='current-main-gpu-phase-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(x['status']=='NOT_RUN' for x in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix());task['implementation']['completed'].append('当前保留源码新增实际RTX3060Laptop绑定的混合1198对象4200回调持续诊断，原600热身/3600测量、12时钟负控及13进程回收通过：模拟60.0039Hz/P955.1368ms，回调CPU P9511.8ms、启动间隔P9537ms，成功回调43.21/s不等于物理FPS。主3D GPU查询在实际第688回调后启用，3558非零提交样本P951.37728ms，另54保留画面样本，3612查询全部回收；包含末4200回调Tick之后101样本，未截掉尾部求好值。CPU末128帧中125非保留帧P9515.7ms，资源/相机9.4ms、动画绑定5.3ms、其中输出获取4.4ms，子成本重叠不可相加；8新负控通过。主GPU范围排除动画/证书/阴影/合成/浏览器，不能替代完整帧资格；生产源码未变。')
task['implementation']['remaining'][0]='保持当前副作用定向订阅、固定UI画布、同步保留WebGL和0/4ms RAF-only调度。当前主3D GPU P951.38ms不足以解释回调间隔37ms；下一步细分CPU资源准备内selected_output_acquire的准入、驱动提交、证书读取与发布，必要时补动画/阴影/合成GPU范围。诊断计时有开销，125帧CPU与3612GPU样本/4200回调范围不同，不相加或冒充完整帧；完整矩阵、输入稳定性及内存资格待验，听音/管理员堆采样暂缓不变。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),mainGpuP95=a['mainGpuWithSubmissions']['p95'],cpuP95=a['cpu']['elapsed']['p95'])))
