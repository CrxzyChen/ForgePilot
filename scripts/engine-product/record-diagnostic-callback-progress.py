"""Preserve unavailable native counters and the rejected ordinary-latency trial."""
import datetime,hashlib,json,pathlib,tempfile
root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};seen=set();substitutions=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):
    with pathlib.Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
contract=root/'docs/development/contracts/N08-DIAGNOSTIC-CALLBACK-STABILITY.json';spec=read(contract);s=spec['sources'][0];candidate=pathlib.Path(s['snapshot']).with_name('candidate-Workbench.tsx')
failed_script=base/'diagnostic-callback-check-0o5quY/check-before-window-lifecycle-fix.mjs'
aliases={(str(pathlib.Path(s['path']).resolve()),sha(candidate)):str(candidate),(str((root/'scripts/engine-product/check-diagnostic-callback-stability.mjs').resolve()),sha(failed_script)):str(failed_script)}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();key=str(p);actual=hashes.get(key) or sha(p)
    if expected is not None and actual!=expected:
        snapshot=aliases.get((key,expected));assert snapshot,(key,expected,actual);assert sha(snapshot)==expected
        hashes[snapshot]=expected;entry=dict(path=key,sha256=expected,capturedAs=snapshot)
        if entry not in substitutions:substitutions.append(entry)
        return pathlib.Path(snapshot)
    hashes[key]=actual;return p
def bound(p):
    p=bind(p);r=read(p)
    if p in seen:return r
    seen.add(p)
    for kind in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in r.get(kind,{}).items():
            q=bind(name,h)
            if q.name=='prepared.json':bound(q)
    return r
def gate(p,passed=True):
    g=bound(p);assert g['status']==('PASS' if passed else 'FAIL') and len(g['cases'])==1 and not g['skips'] and not g['changedInputs']
    assert g['cases'][0]['status']==g['status']
    if passed:assert not g['failures']
    return g
bound(contract);bind(s['snapshot'],s['sha256']);assert sha(s['path'])==s['sha256'];bind(s['path']);bind(candidate)
previous=base/'native-execution-progress-ie8gyz6b/result.json';bind(previous)
rcs_contract=root/'docs/development/contracts/N08-NATIVE-RUNTIME-CALL-STATS.json';bound(rcs_contract)
rcs_folder=base/'input-capture-page-prepared-D6ITEQ/capture-75FqAJ';rcs=bound(rcs_folder/'native-runtime-call-stats-analysis.json')
rcs_gate=root/'artifacts/engine-functional/N08/native-runtime-call-stats/run-AeJK9w/result.json';gate(rcs_gate);bound(rcs_folder.parent/'prepared.json')
assert rcs['counterAttribution']=='NOT_AVAILABLE' and rcs['counterRecords']==0 and rcs['rendererV8CallFunctionSpans']==451 and len(rcs['negativeControls'])==4
check_path=root/'artifacts/engine-functional/N08/diagnostic-callback-stability/run-alp160/result.json';check=gate(check_path)
probe_path=next(pathlib.Path(p) for p in check['artifactHashes'] if p.endswith('probe.json'));probe=bound(probe_path)
assert probe['rows']['original']['renders']==600 and probe['rows']['candidate']['renders']==0
for r in probe['rows'].values():
    assert r['updates']==600 and r['tick']==600 and r['retired'] and not r['errors']
    assert r['markupStable'] and r['sourceRouting'] and r['staleInert'] and r['outerReplacement'] and r['projectRemount'] and len(r['missingErrors'])==2
failed_path=root/'artifacts/engine-functional/N08/diagnostic-callback-stability/run-5z5JY6/result.json';failed=gate(failed_path,False)
input_rows=[]
for label,relative,gate_relative in [('candidate','input-capture-page-prepared-8OksVV/capture-2fvrcC','run-4DxJsu'),('control','input-capture-page-prepared-hLJbGU/capture-MwHrnQ','run-fE5mty')]:
    folder=base/relative;raw=bound(folder/'result.json');a=bound(folder/'input-latency-analysis.json');gp=root/f'artifacts/engine-functional/N08/input-diagnostics-off/{gate_relative}/result.json';gate(gp);bound(folder.parent/'prepared.json')
    assert len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[]) and len(a['negativeControls'])==5
    assert raw['optionalStageReports']=='NOT_ENABLED' and raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    input_rows.append(dict(label=label,raw=str(folder/'result.json'),analysis=str(folder/'input-latency-analysis.json'),gate=str(gp),upperBoundMs=a['upperBoundMs'],budget=a['budget'],negativeControls=a['negativeControls'],retirement=raw['retirement']))
gain=input_rows[1]['upperBoundMs']['p95']-input_rows[0]['upperBoundMs']['p95'];assert gain<5
for name in ('capture-native-runtime-call-stats.mjs','analyze-native-runtime-call-stats.py','check-diagnostic-callback-stability.mjs','prepare-diagnostic-callback-control.mjs'):bind(root/'scripts/engine-product'/name)
bind(pathlib.Path(__file__))
for pattern in ('diagnostic-callback-*.log','native-runtime-call-stats-*.log'):
    for p in base.glob(pattern):
        if p.name!='diagnostic-callback-record.log':bind(p)
record=dict(identity='n08-diagnostic-callback-progress/1',status='NATIVE_COUNTER_UNAVAILABLE_DIAGNOSTIC_CALLBACK_TRIAL_REJECTED_RESTORED',qualification='NOT_RUN',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),previous=str(previous),
    nativeCounters=dict(contract=str(rcs_contract),gate=str(rcs_gate),analysis=str(rcs_folder/'native-runtime-call-stats-analysis.json'),status=rcs['status'],counterAttribution=rcs['counterAttribution'],counterRecords=0,rendererV8CallFunctionSpans=451,negativeControls=rcs['negativeControls'],input=rcs['input'],retirement=rcs['retirement'],references=rcs['references'],limitations=rcs['limitations']),
    trial=dict(contract=str(contract),check=str(check_path),probe=str(probe_path),react=probe['rows'],input=input_rows,improvementMs=gain,requiredImprovementMs=5,decision='REJECTED_AND_EXACTLY_RESTORED',restoredSha256=sha(s['path']),candidateSnapshot=str(candidate),repeat='NOT_RUN: first candidate/control failed the predeclared minimum improvement, so repeating cannot satisfy both-candidates requirement.'),
    failures=[dict(kind='initial_checker_syntax_error',log=str(base/'diagnostic-callback-check.log'),resolution='Fixed missing case object closing brace before any test ran.'),dict(kind='checker_window_lifecycle',gate=str(failed_path),snapshot=str(failed_script),cases=failed['cases'],probe=str(base/'diagnostic-callback-check-0o5quY/probe.json'),resolution='Original arm passed600ticks, then Electron automatic quit interrupted candidate window load. Added explicit window-all-closed handler and explicit failure assertion; both arms reran successfully without changing production assertions.'),dict(kind='ordinary_input_budget',candidate=input_rows[0]['budget'],control=input_rows[1]['budget'])],
    findings=['Actual current Electron44.1.1 acceptsV8runtime_stats tracing categories but emits0runtime-call-stats fields across allthreads, despite451renderer v8.callFunction spans. Counter attribution remains unavailable; cause not established and absence is not zero cost. Full120diagnostic inputsP9596.7699ms retained separately fromordinaryqualification.',
    'Identified two inline diagnostic source callbacks recreated inside WorkbenchRuntimeView tick subscription, defeating PlayerDiagnosticPanel memo. Hoisting unchanged callback bodies to outer game branch removed600of600extra panelbodyrenders in actualReact/extracted gamebranch probe whiletick600,markup,source routing,staleguards,missingerrors,outerfile replacement,project remountandunmount remainedcorrect.',
    'Ordinary unprofiled same120inputs/600warmup/mixed1198object/DPI1: candidateP95114.9171msFAIL vs adjacent frozencontrol115.6337msFAIL, only0.7166ms improvement. Belowpredeclared5ms, no repeat orproductionadoption; exactWorkbenchsource restored. This does not establish a significant input bottleneck despite deterministic work reduction.',
    'Candidate types andtargetedlint passed; actual negative andfailurelogs preserved. Bothordinarycaptures13processesretiredand5negativecontrolseach; RCSdiagnostic13processesretiredand4coveragecontrols. FixedUIpresenter,preserved synchronizedWebGL,RAF-only0/4ms2preptasks unchanged.'],
    next=['Prioritize the larger measured receive/admission cost or frame preparation/queueing; do not repeat the diagnosticcallback-only or unavailableRCS experiments unchanged.','Use bounded instrumentation around complete receiver operations to separate enumeration/freezing andvalidation without per-node clock overhead. Only retain ordinary-path improvements with corresponding correctness andlatency evidence.','FullN08-02profile/DPI/input/memoryqualification stillpending; listening/adminheap deferrals unchanged.'],capturedSourceBindings=substitutions,hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='diagnostic-callback-progress-',dir=base))/'result.json';out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
p=root/'docs/development/ENGINE-PLAN.json';plan=read(p);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02');assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('继续核查原生计数：Electron44.1.1列出并接受V8 runtime_stats分类，但本轮虽有451个renderer v8.callFunction片段，所有线程均无runtime-call-stats字段；明确计数不可用，不将缺失当零耗时。完整120输入诊断P9596.770ms单列，4覆盖负控及13进程回收。定位并试验将诊断面板两个资源定位回调移出Tick订阅：真实React/提取游戏分支600更新使面板额外渲染600→0，Tick、DOM、定位/失效/错误、外层文件替换、项目挂载与回收均保持。普通候选P95114.917msFAIL、相邻冻结对照115.634msFAIL，仅改善0.717ms未达预定5ms；未进入复测，已精确恢复源码。两轮各5负控/13进程回收；候选类型/lint通过。检查器最初语法与双窗口自动退出失败保留，修复后原断言完整重跑通过，不以PASS采集标签掩盖预算失败。')
task['implementation']['remaining'][0]='保持已确认不闪烁的固定UI画布、同步保留WebGL与0/4ms RAF-only调度。诊断回调稳定化虽消除600次渲染但普通P95仅改善0.717ms，已恢复，不重复相同试验。当前Electron原生runtime_stats未输出计数；下一步对完整消息接收/所有权/校验操作作有界分段，避免逐节点时钟开销和CPU采样启动干扰，或针对已测帧准备/排队大项优化。普通输入稳定性、完整N08矩阵/内存资格及听音/管理员堆采样暂缓仍未完成。'
p.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8');print(json.dumps(dict(result=str(out),bindings=len(hashes),improvementMs=gain,decision='REJECTED_AND_EXACTLY_RESTORED')))
