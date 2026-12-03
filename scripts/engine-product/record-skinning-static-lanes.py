"""Record compiled-source inspection and a rejected static-lane shader experiment."""
import datetime
import hashlib
import json
import pathlib
import re
import shutil
import tempfile

root = pathlib.Path.cwd()
base = root/'artifacts/engine-product/N08'
read = lambda p: json.loads(pathlib.Path(p).read_text(encoding='utf8'))
hashes = {}
substitutions = []


def sha(p):
    with open(p, 'rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def bind(p):
    p = pathlib.Path(p).resolve()
    hashes[str(p)] = sha(p)
    return p


contract_path = bind(root/'docs/development/contracts/N08-SKINNING-STATIC-LANES.json')
contract = read(contract_path)
previous = bind(root/contract['baseline'])
restore_log = bind(base/'skinning-static-lanes-restore.log')
restoration = read(bind(json.loads(restore_log.read_text().strip())['result']))
snapshot = bind(restoration['snapshot'])
production = bind(restoration['source'])
original = bind(contract['sources'][0]['snapshot'])
assert sha(snapshot) == restoration['candidateSha256'] == '0ab8ae8ba512d92205e24c43de707e582fe0010bad6ab19ed65c57ad48fc47bc'
assert sha(production) == sha(original) == contract['sources'][0]['sha256']


def verify_map(mapping):
    for p, expected in mapping.items():
        if sha(p) == expected:
            bind(p)
        else:
            assert pathlib.Path(p).resolve() == production and expected == sha(snapshot), (p, expected)
            row = dict(source=p, expectedSha256=expected, snapshot=str(snapshot))
            if row not in substitutions:
                substitutions.append(row)


gates = []
for name in ['joint-matrix-shader-translation', 'skinning-static-lanes-gpu', 'skinning-static-lanes-async-pool',
             'skinning-static-lanes-window', 'skinning-static-lanes-translation', 'skinning-static-lanes-input', 'skinning-static-lanes-tail']:
    log = bind(base/(name+'.log'))
    matches = re.findall(r'D:\\game-creator\\artifacts\\engine-functional\\[^\r\n;]+\\run-[A-Za-z0-9]+',log.read_text(encoding='utf8'))
    assert len(matches) == 1, (name, matches)
    path = bind(pathlib.Path(matches[0])/'result.json')
    gate = read(path)
    assert gate['status'] == 'PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    assert all(c['status'] == 'PASS' for c in gate['cases'])
    verify_map(gate['hashes'])
    verify_map(gate['artifactHashes'])
    gates.append(dict(log=name,path=str(path),scope=gate['scope'],cases=gate['cases']))

gpu = gates[1]['cases'][0]['details']
assert gpu['comparisons'] == 90 and gpu['fields'] == 552960 and gpu['accepted'] == 54 and gpu['rejected'] == 36
assert gpu['ownedAfterClose'] == 0
pool = gates[2]['cases'][0]['details']
assert len(pool['cases']) == 10 and pool['fullOutputValidation'] is True and pool['ownedAfterClose'] == 0
window = gates[3]['cases'][0]['details']
assert all(window[k] for k in ['actualPngEqual','pointerEqual','devicePngEqual'])
assert window['sceneRegions'] == [672,672,672] and window['ownedAfterClose'] == 0
translated = read(bind(gates[4]['cases'][0]['details']['translation']))
assert len(translated['rows']) == 8 and translated['ownedAfterClose'] == 0
assert translated['counts']['created'] == translated['counts']['deleted']
for row in translated['rows']:
    if row['label'].startswith('static'):
        assert 'dyn_index_uvec4_uint4_int' not in row['translated'] and 'dyn_index_vec4_float4_int' not in row['translated']
    if row['label'].startswith('original'):
        assert 'dyn_index_uvec4_uint4_int' in row['translated'] and 'dyn_index_vec4_float4_int' in row['translated']

windows = []
for label, folder in [
    ('adjacent-original','input-capture-page-prepared-6WZWcf/capture-IE7UuC'),
    ('static-standard','input-capture-page-prepared-4pbyas/capture-upaT3X'),
    ('static-all120','input-capture-page-prepared-4pbyas/capture-1RRMbv'),
]:
    raw_path = bind(base/folder/'result.json')
    raw = read(raw_path)
    latency = read(bind(raw_path.parent/'input-latency-analysis.json'))
    assert raw['status'] == 'PASS' and latency['status'] == 'COLLECTION_VALIDATED' and latency['budget'] == 'FAIL'
    assert latency['upperBoundMs']['samples'] == 120 and len(latency['negativeControls']) == 5
    assert raw['retirement'] == dict(checked=13, alive=[]) and raw['webglContext']['desynchronized'] is False
    assert raw['presentationInputTrace']['overflow'] == 0
    assert raw['finalRuntime']['status'] == 'paused' and 'hostScheduleOverload' not in raw['finalRuntime']
    verify_map(latency['hashes'])
    row = dict(label=label,raw=str(raw_path),input=latency['upperBoundMs'],budget=latency['budget'],commits=latency['commits'])
    if label != 'static-standard':
        stage = read(bind(raw_path.parent/'input-tail-stage-analysis.json'))
        timing = read(bind(raw_path.parent/'input-gpu-timing-analysis.json'))
        assert stage['status'] == 'ALL120_STAGES_VALIDATED' and len(stage['negativeControls']) == 3
        assert timing['status'] == 'MEASURED_NOT_QUALIFIED' and len(timing['negativeControls']) == 10
        assert not timing['animation']['pending'] and not timing['animation']['measuredWithoutCompletedFence']
        assert timing['animation']['queries']['created'] == timing['animation']['queries']['deleted']
        verify_map(stage['hashes']); verify_map(timing['hashes'])
        row.update(stages=stage['stages'],animation={k:v for k,v in timing['animation'].items() if k!='pairs'})
    windows.append(row)

for p in base.glob('skinning-static-lanes-*.log'):
    bind(p)
for p in (root/'scripts/engine-product').glob('*skinning-static-lanes*'):
    if p.is_file():
        bind(p)
bind(root/'scripts/engine-product/check-joint-matrix-shader-translation.mjs')
prior = read(previous)
for item in prior['restoredProduction']:
    assert sha(bind(item['path'])) == item['sha256']

out = pathlib.Path(tempfile.mkdtemp(prefix='skinning-static-lanes-progress-',dir=base))
report = dict(identity='n08-skinning-static-lanes-progress/1',status='STATIC_LANES_REJECTED_ORIGINAL_RESTORED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),contract=str(contract_path),
    candidate=str(snapshot),original=str(original),restoredProduction=prior['restoredProduction'],
    archivedSourceSubstitutions=substitutions,gates=gates,windows=windows,
    findings=[
        'Actual ANGLE/D3D11 compiler-input HLSL retains conditional palette reuse and dynamic vector index/clamp helpers in both rejected reuse variants. The diagnostic contains no final NVIDIA ISA; it cannot establish that the vendor compiler flattened branches or quantify executed texture loads.',
        'A separate candidate explicitly spells all four loop iterations using x/y/z/w while retaining all8matrix reads, all8weight terms includingzero and original result/blended accumulation order. Actual base/morph translations remove both joint andweight dynamicvec4 helper names. This source reduction is not proof of lower final machine work.',
        'Strict90case/552960field GPU comparison passed:finite values and signedzero matchbitwise,NaN classes match,54valid/36rejected decisions match. Original async pool10subcases,full-field/multichunk validation andactual windowPNG,pointer,Scene672regions,idle/device recovery andzeroownedresources pass. Typecheck andtargeted lint pass.',
        'Ordinary120input P95=103.4222ms and106.5904ms remainFAIL100ms. All120 candidate animationquery P50=6.623232ms/P95=11.771904ms; all173queries retired. Adjacent originalP95=106.8632ms,animationP50=6.709248ms/P95=9.9072ms. No demonstrated causal benefit from this small sample; candidate archived and production shader restored byte-for-byte.',
        'Input captures ran sequentially without concurrent local build/test/analysis. Pixel,identity,ledger,warmup and13process retirement checks pass; preserve normal composition andowner-confirmedno whole-windowflicker. Neither translation norGPU query norcapturePage qualifies physical scanout.',
    ],
    next='Measure per-part submission/gather costs before further shader arithmetic changes. Current dispatchOwnedBatch still issues128drawArrays transform-feedback submissions for32actors*4parts, then gather copies per output; one batch fence/readback does not collapse GPU submissions. Attribute CPU submission and GPU bracket durations separately without subtracting clock domains. Freeze any batching/ownership change and preserve per-output isolation,full validation,cancellation/device cleanup andordinary integration.',
    limitations=['N08-02 remains IMPLEMENTING; allthree acceptanceNOT_RUN.100ms inputbudget stillfails.',
        'No shader optimization adopted. Full-frame/default-input/cross-profile/physical scanout/memory qualification andexisting N06listening/adminterminal deferrals remain incomplete.'],hashes=hashes)
result = out/'result.json'
result.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path)
task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('skinning-static-lanes-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json')
task['evidence'].append(result.relative_to(root).as_posix())
task['implementation']['completed'].append('采集原shader及两种矩阵复用方案的实际ANGLE/D3D11 HLSL：保留复用分支和动态向量索引，未获得厂商最终ISA，不推断驱动展平。另测静态展开4轮循环，base/morph动态joint/weight索引助手消失，保留8项原顺序；90组/552960字段严格GPU对照、原池10子项及真实像素/输入/静止/设备/回收通过。普通输入P95=103.4222/106.5904ms仍FAIL，动画GPU P95=11.771904ms；相邻原shader为106.8632ms/9.9072ms，无收益证据，方案已归档并精确恢复。所有173查询和13进程退出，未推进验收。')
task['implementation']['remaining'][0]='以无闪烁生产基线继续输入优化；原shader最新P95=106.8632ms仍超100ms。矩阵复用和静态循环展开均无收益已撤回。下一步测量32角色×4部件的128次transform-feedback提交及逐输出gather开销，区分宿主提交与GPU查询区间，不相减推算队列；若改批处理，先冻结所有权/失败基线，保留每输出隔离、完整验证、取消/设备回收与普通入口。保持2次预检查、质量/规模/预算及物理呈现、跨档位/DPI、内存设备暂缓。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),files=len(hashes),gates=len(gates),windows=len(windows),productionRestored=True)))
