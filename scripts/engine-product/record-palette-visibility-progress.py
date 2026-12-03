"""Bind nested attribution and the rejected inverse callback trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={}
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    p=pathlib.Path(p).resolve()
    if p not in cache:
        with p.open('rb') as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None:assert actual==expected,(str(p),expected,actual)
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);d=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in d.get(key,{}).items():bind(name,h)
    return d
def gate(p):
    d=bound(p);assert d['status']=='PASS' and len(d['cases'])==1
    assert not d['failures'] and not d['skips'] and not d['changedInputs'];return d

folder=base/'studio-engine-profile-prepared-UGlkzP/capture-daREYa';analysis=bound(folder/'palette-visibility-part-analysis.json');raw=bound(folder/'result.json')
gate(root/'artifacts/engine-functional/N08/palette-visibility-parts/run-P3tsDE/result.json')
assert raw['status']=='PASS' and raw['progress']['frames']==4200 and raw['retirement']==dict(checked=13,alive=[])
assert len(analysis['negativeControls'])==7 and len(analysis['originalPhaseControls'])==8 and len(analysis['originalClockControls'])==12
assert analysis['rows']==123 and analysis['palettePreparedRows']==121 and analysis['retainedPictureRows']==5
assert analysis['qualification']=='NOT_RUN' and not analysis['productionChanged']
local_folder=base/'inverse-finite-scan-check-xOpCNK';local=bound(local_folder/'analysis.json')
gate(root/'artifacts/engine-functional/N08/inverse-finite-scan/run-eQTpK8/result.json')
assert local['candidateDecision']=='REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED' and local['reduction']<.10
assert local['verify']==dict(matrices=2192,rejections=96,accessCases=2,palettes=1280,invalidPoses=7,inverseCases=5296,inverseRejects=95,customCases=4,heldFrame=True,detachedOutput=True)
spec=bound(root/'docs/development/contracts/N08-INVERSE-FINITE-SCAN.json')
assert sha(spec['source'])==spec['sourceSha256'] and sha(spec['snapshot'])==spec['sourceSha256']
assert sha(local['candidate'])==local['candidateSha256']
diagnostic_spec=bound(root/'docs/development/contracts/N08-PALETTE-VISIBILITY-PARTS.json')
for p,h in diagnostic_spec['sourceHashes'].items():bind(p,h)
for name in ('prepare-palette-visibility-parts.mjs','capture-palette-visibility-parts.mjs','analyze-palette-visibility-parts.py','check-inverse-finite-scan.mjs'):
    bind(root/'scripts/engine-product'/name)
for pattern in ('palette-visibility-part-*.log','inverse-finite-scan-*.log'):
    for p in base.glob(pattern):bind(p)
bind(base/'inverse-finite-scan-before-anchor-fix.mjs');bind(__file__)
assert not (base/'palette-visibility-part-lint-final.log').read_text(encoding='utf8').strip()
assert '4 !== 2' in (base/'inverse-finite-scan-anchor-failure.log').read_text(encoding='utf8')
record=dict(identity='n08-palette-visibility-progress/1',status='NESTED_ATTRIBUTION_MEASURED_INVERSE_SCAN_REJECTED_PRODUCTION_UNCHANGED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',analysis=str(folder/'palette-visibility-part-analysis.json'),
    rows=analysis['rows'],palettePreparedRows=analysis['palettePreparedRows'],retainedPictureRows=analysis['retainedPictureRows'],palette=analysis['palette'],visibility=analysis['visibility'],demand=analysis['demand'],
    paletteResidual=analysis['paletteResidual'],visibilityResidual=analysis['visibilityResidual'],activeCpu=analysis['activeCpu'],
    fullWindow=analysis['fullWindow'],hardware=analysis['hardware'],retirement=analysis['retirement'],localInverseTrial=local,
    productionChanged=False,presentationInvariants=spec['invariants'],sourceHashes=diagnostic_spec['sourceHashes'],
    controls=dict(nested=7,originalPhases=8,originalClock=12),
    failuresPreserved=['Initial candidate source anchor matched three different result.some sites and was rejected before launch. Tightened only to the inverse-overflow site; original script/log retained.',
        'Full palette preparation improved8.57percent, below preregistered10percent. Candidate retained as evidence only, no ordinary candidate run or production installation.'],
    limitations=analysis['limitations']+['No new ordinary input measurement. Prior95.63ms control remains a single prior measurement, not stable qualification.',
        'AllN08-02acceptance remain NOT_RUN. Listening and administrator heap sampling deferrals remain.'],
    next='Measure privateMatrixValues structural proof versus resolve/prepare work within measured0.674ms matrix retrieval, and distinguish copy/finite scans from inverse math within0.725ms matrix admission. Preserve shape restrictions and all validations; do not repeat fixed-k unroll or inverse scan unchanged. No typed-cold-storage experiment justified by0.210ms compose scope.',hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='palette-visibility-progress-',dir=base));result=out/'result.json'
result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('palette-visibility-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('继续细分主线程控制器耗时：完整4200回调、123普通CPU尾行（121次palette准备/2缓存命中）中，调色板输入准入均值0.216ms、矩阵复制/求逆准入0.725ms、合成/打包0.210ms；可见性资源/模型矩阵/裁剪均值0.0415/0.6740/0.3228ms。新增7负控与原12时钟/8阶段、13进程回收通过，嵌套观察开销与GC/等待未冒认为指令自耗时。求逆Float64结果some改全16lane索引扫描隔离试验，5296矩阵/95求逆拒绝、2192算术对照、1280完整palette、7晚期失败和4自定义方法对照通过；完整prepare中位1.225→1.120ms仅8.57%未达预定10%，未接入生产。宽泛源码锚点首次拒绝和修正、候选与样本留档；不再按乘法或资源读取主瓶颈推进，生产与防闪烁设置未改，验收仍NOT_RUN。')
task['implementation']['remaining'][0]='继续归因已测模型矩阵获取0.674ms中的私有数组结构证明/矩阵准备，以及矩阵准入0.725ms中的复制/有限性扫描/求逆；保持原结构限制、完整验证与失败顺序。固定k展开5.24%与求逆some扫描8.57%均未达局部门槛，不原样重复；合成仅0.210ms，暂不开展冷矩阵存储类型试验。保持固定可见UI、preserveDrawingBuffer、desynchronized:false、RAF-only及0/4ms；上轮普通95.63ms不是本轮或稳定资格，完整N08矩阵、输入/内存资格、听音及管理员堆采样仍待完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),productionChanged=False,localReduction=local['reduction'])))
